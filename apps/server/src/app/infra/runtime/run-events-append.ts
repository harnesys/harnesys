import { eq } from 'drizzle-orm';
import { codedRunError, type PendingSessionEvent, type SessionEvent } from 'harnesys';
import type { Kysely, Transaction } from 'kysely';
import { sql } from 'kysely';
import { ThreadValidationException } from '../../domain/thread/thread.error.ts';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import { runEventsTable, runsTable } from '../org-sqlite/schema/index.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import type { RunWriteExecutor } from './run-append-context.ts';
import { runEventRowsQuery, runEventRowToSessionEvent } from './run-event-rows.ts';
import { rowToEvent } from './sqlite-thread-truncate.ts';

export interface AppendOneInput {
  orgId: string;
  pending: PendingSessionEvent;
  runId: string;
  threadId: string;
  now: number;
  counter: number;
  persistedMax: number;
  agentId?: string;
  agentName?: string;
}

export interface AppendOneResult {
  event: SessionEvent;
  counter: number;
  persistedMax: number;
}

export interface RunEventRowInput {
  orgId: string;
  pending: PendingSessionEvent;
  runId: string;
  threadId: string;
  now: number;
  seq: number;
  threadSeq: number;
  agentId?: string;
  agentName?: string;
}

export interface BuiltRunEvent {
  event: SessionEvent;
  row: RunEventInsertRow;
}

export interface RunEventInsertRow {
  org_id: string;
  thread_id: string;
  thread_seq: number;
  run_id: string;
  seq: number;
  type: string;
  timestamp: number;
  metadata: string;
  client_event_id: string | null;
  conversational: number;
}

export interface ClientEventKey {
  threadId: string;
  clientEventId: string;
}

export type RunEventObserver = (
  executor: RunWriteExecutor,
  runId: string,
  threadId: string,
  events: SessionEvent[],
) => void;

export type RunEventPreparer = (
  db: OrgSqliteDb,
  runId: string,
  threadId: string,
  events: PendingSessionEvent[],
) => PendingSessionEvent[];

export function applyRunEventPreparer(
  db: OrgSqliteDb | undefined,
  prepare: RunEventPreparer | undefined,
  runId: string,
  threadId: string,
  events: PendingSessionEvent[],
): PendingSessionEvent[] {
  if (prepare === undefined) {
    return events;
  }
  if (db === undefined) {
    throw codedRunError(
      'run_event_prepare_unavailable',
      'run-event prepare hook requires a sqlite session',
    );
  }
  return prepare(db, runId, threadId, events);
}

export function joinedRows(tx: OrgSqliteDb) {
  return tx
    .select({ event: runEventsTable, agentId: runsTable.agentId, agentName: runsTable.agentName })
    .from(runEventsTable)
    .leftJoin(runsTable, eq(runsTable.runId, runEventsTable.runId));
}

export function rowsToEvents(
  rows: Array<{
    event: typeof runEventsTable.$inferSelect;
    agentId: string | null;
    agentName: string | null;
  }>,
): SessionEvent[] {
  return rows.map((row) => rowToEvent(row.event, { id: row.agentId, name: row.agentName }));
}

export function clientEventIdOf(event: PendingSessionEvent): string | undefined {
  return (event as { clientEventId?: string }).clientEventId;
}

export function seqOf(event: PendingSessionEvent | SessionEvent): number {
  return (event as { seq?: number }).seq ?? 0;
}

export function clientEventKeyOf(threadId: string, clientEventId: string): string {
  return `${threadId}\u0000${clientEventId}`;
}

function isConversationalType(type: string): boolean {
  return type === 'user' || type === 'run.completed';
}

async function findByClientEventId(
  executor: RunWriteExecutor,
  orgId: string,
  threadId: string,
  clientEventId: string,
): Promise<SessionEvent | null> {
  const existing = await runEventRowsQuery(executor)
    .where('run_events.org_id', '=', orgId)
    .where('run_events.thread_id', '=', threadId)
    .where('run_events.client_event_id', '=', clientEventId)
    .executeTakeFirst();
  return existing === undefined ? null : runEventRowToSessionEvent(existing);
}

export async function findClientEvents(
  executor: RunWriteExecutor,
  orgId: string,
  keys: ClientEventKey[],
): Promise<Map<string, SessionEvent>> {
  const found = new Map<string, SessionEvent>();
  if (keys.length === 0) {
    return found;
  }
  const threadIds = [...new Set(keys.map((key) => key.threadId))];
  const clientEventIds = [...new Set(keys.map((key) => key.clientEventId))];
  const rows = await runEventRowsQuery(executor)
    .where('run_events.org_id', '=', orgId)
    .where('run_events.thread_id', 'in', threadIds)
    .where('run_events.client_event_id', 'in', clientEventIds)
    .execute();
  for (const row of rows) {
    if (row.client_event_id !== null) {
      found.set(
        clientEventKeyOf(row.thread_id, row.client_event_id),
        runEventRowToSessionEvent(row),
      );
    }
  }
  return found;
}

export function buildRunEventRow(input: RunEventRowInput): BuiltRunEvent {
  const conversational = isConversationalType(input.pending.type);
  const agent = {
    ...(input.agentId ? { agentId: input.agentId } : {}),
    ...(input.agentName ? { agentName: input.agentName } : {}),
  };
  const clientEventId = clientEventIdOf(input.pending);
  return {
    event: {
      ...agent,
      ...input.pending,
      seq: input.seq,
      runId: input.runId,
      threadSeq: input.threadSeq,
      conversational,
    } as SessionEvent,
    row: {
      org_id: input.orgId,
      thread_id: input.threadId,
      thread_seq: input.threadSeq,
      run_id: input.runId,
      seq: input.seq,
      type: input.pending.type,
      timestamp: input.now,
      metadata: JSON.stringify({ ...agent, ...input.pending }),
      client_event_id: clientEventId ?? null,
      conversational: conversational ? 1 : 0,
    },
  };
}

export async function nextRunThreadSeq(
  executor: Kysely<OrgDB> | Transaction<OrgDB>,
  orgId: string,
  threadId: string,
): Promise<number> {
  const row = await executor
    .updateTable('threads')
    .set({ last_thread_seq: sql<number>`last_thread_seq + 1` })
    .where('org_id', '=', orgId)
    .where('id', '=', threadId)
    .returning('last_thread_seq')
    .executeTakeFirst();
  if (row === undefined) {
    throw new ThreadValidationException(`thread not found: ${threadId}`);
  }
  return row.last_thread_seq;
}

export async function bumpRunThreadConversationCount(
  executor: RunWriteExecutor,
  orgId: string,
  threadId: string,
  delta: number,
): Promise<void> {
  if (delta === 0) {
    return;
  }
  await executor
    .updateTable('threads')
    .set({
      conversation_count: sql<number>`MAX(0, conversation_count + ${delta})`,
    })
    .where('org_id', '=', orgId)
    .where('id', '=', threadId)
    .execute();
}

export async function appendOneEvent(
  executor: RunWriteExecutor,
  input: AppendOneInput,
): Promise<AppendOneResult> {
  const clientEventId = clientEventIdOf(input.pending);
  if (clientEventId !== undefined) {
    const existing = await findByClientEventId(
      executor,
      input.orgId,
      input.threadId,
      clientEventId,
    );
    if (existing) {
      return {
        event: existing,
        counter: input.counter,
        persistedMax: input.persistedMax,
      };
    }
  }
  const pre = seqOf(input.pending);
  const seq = pre > 0 ? pre : input.counter + 1;
  const counter = seq > input.counter ? seq : input.counter;
  const persistedMax = seq > input.persistedMax ? seq : input.persistedMax;
  const threadSeq = await nextRunThreadSeq(executor, input.orgId, input.threadId);
  const built = buildRunEventRow({
    orgId: input.orgId,
    pending: input.pending,
    runId: input.runId,
    threadId: input.threadId,
    now: input.now,
    seq,
    threadSeq,
    ...(input.agentId ? { agentId: input.agentId } : {}),
    ...(input.agentName ? { agentName: input.agentName } : {}),
  });
  await executor.insertInto('run_events').values(built.row).execute();
  if (built.row.conversational === 1) {
    await bumpRunThreadConversationCount(executor, input.orgId, input.threadId, 1);
  }
  return { event: built.event, counter, persistedMax };
}
