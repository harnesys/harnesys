import { and, eq, inArray } from 'drizzle-orm';
import type { PendingSessionEvent, SessionEvent } from 'harnesys';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import { runEventsTable, runsTable } from '../org-sqlite/schema/index.ts';
import { bumpConversationCount, nextThreadSeq } from '../org-sqlite/thread-transcript.store.ts';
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
  row: typeof runEventsTable.$inferInsert;
}

export interface ClientEventKey {
  threadId: string;
  clientEventId: string;
}

export type RunEventObserver = (
  tx: OrgSqliteDb,
  runId: string,
  threadId: string,
  events: SessionEvent[],
) => void;

export type RunEventPreparer = (
  tx: OrgSqliteDb,
  runId: string,
  threadId: string,
  events: PendingSessionEvent[],
) => PendingSessionEvent[];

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

function findByClientEventId(
  tx: OrgSqliteDb,
  orgId: string,
  threadId: string,
  clientEventId: string,
): SessionEvent | null {
  const existing = joinedRows(tx)
    .where(
      and(
        eq(runEventsTable.orgId, orgId),
        eq(runEventsTable.threadId, threadId),
        eq(runEventsTable.clientEventId, clientEventId),
      ),
    )
    .get();
  return existing
    ? rowToEvent(existing.event, { id: existing.agentId, name: existing.agentName })
    : null;
}

export function findClientEvents(
  tx: OrgSqliteDb,
  orgId: string,
  keys: ClientEventKey[],
): Map<string, SessionEvent> {
  const found = new Map<string, SessionEvent>();
  if (keys.length === 0) {
    return found;
  }
  const threadIds = [...new Set(keys.map((key) => key.threadId))];
  const clientEventIds = [...new Set(keys.map((key) => key.clientEventId))];
  const rows = joinedRows(tx)
    .where(
      and(
        eq(runEventsTable.orgId, orgId),
        inArray(runEventsTable.threadId, threadIds),
        inArray(runEventsTable.clientEventId, clientEventIds),
      ),
    )
    .all();
  for (const row of rows) {
    const clientEventId = row.event.clientEventId;
    if (clientEventId !== null) {
      found.set(
        clientEventKeyOf(row.event.threadId, clientEventId),
        rowToEvent(row.event, { id: row.agentId, name: row.agentName }),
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
      orgId: input.orgId,
      threadId: input.threadId,
      threadSeq: input.threadSeq,
      runId: input.runId,
      seq: input.seq,
      type: input.pending.type,
      timestamp: input.now,
      metadata: JSON.stringify({ ...agent, ...input.pending }),
      clientEventId: clientEventId ?? null,
      conversational: conversational ? 1 : 0,
    },
  };
}

export function appendOneEvent(tx: OrgSqliteDb, input: AppendOneInput): AppendOneResult {
  const clientEventId = clientEventIdOf(input.pending);
  if (clientEventId !== undefined) {
    const existing = findByClientEventId(tx, input.orgId, input.threadId, clientEventId);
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
  const threadSeq = nextThreadSeq(tx, input.threadId);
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
  tx.insert(runEventsTable).values(built.row).run();
  if (built.row.conversational === 1) {
    bumpConversationCount(tx, input.threadId, 1);
  }
  return { event: built.event, counter, persistedMax };
}
