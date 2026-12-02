import { codedRunError, type PendingSessionEvent, type SessionEvent } from 'harnesys';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import type { RunWriteExecutor } from './run-append-context.ts';
import { runEventRowsQuery, runEventRowToSessionEvent } from './run-event-rows.ts';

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
) => void | Promise<void>;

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

export function clientEventIdOf(event: PendingSessionEvent): string | undefined {
  return (event as { clientEventId?: string }).clientEventId;
}

export function seqOf(event: PendingSessionEvent | SessionEvent): number {
  return (event as { seq?: number }).seq ?? 0;
}

export function clientEventKeyOf(threadId: string, clientEventId: string): string {
  return `${threadId}\u0000${clientEventId}`;
}

export function isConversationalEventType(type: string): boolean {
  return type === 'user' || type === 'run.completed';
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
  const conversational = isConversationalEventType(input.pending.type);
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
