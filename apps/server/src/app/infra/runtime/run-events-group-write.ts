import type { PendingSessionEvent, SessionEvent } from 'harnesys';
import { sql } from 'kysely';
import { ThreadValidationException } from '../../domain/thread/thread.error.ts';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import { bumpThreadConversationCount } from '../org-sqlite/thread-conversation-count.ts';
import type { RunWriteExecutor } from './run-append-context.ts';
import {
  applyRunEventPreparer,
  type BuiltRunEvent,
  buildRunEventRow,
  type ClientEventKey,
  clientEventIdOf,
  findClientEvents,
  type RunEventObserver,
  type RunEventPreparer,
} from './run-events-append.ts';
import { stampFinalAnswer } from './run-events-final-answer.ts';
import { type PlannedEntry, type PlannedEvent, planEvents } from './run-events-group-plan.ts';

const RUN_EVENT_INSERT_CHUNK = 100;

export interface RunEventAppendOp {
  runId: string;
  threadId?: string;
  advisorySeq?: boolean;
  events: PendingSessionEvent[];
  resolve: (stored: SessionEvent[]) => void;
  reject: (error: unknown) => void;
}

export interface RunEventAppendRequest extends RunEventAppendOp {
  expectedEpoch?: number;
}

export interface RunEventLease {
  runId: string;
  expectedEpoch: number;
}

export interface QueuedAppend {
  op: RunEventAppendOp;
  lease: RunEventLease | null;
}

export type OpOutcome = { ok: true; value: StoredOp } | { ok: false; error: unknown };

export interface RunGroupMeta {
  threadId: string;
  agentId?: string;
  agentName?: string;
}

export interface StoredOp {
  stored: SessionEvent[];
  threadId: string;
}

export interface RunGroupState {
  counter: number;
  persistedMax: number;
  seqSeen: Map<number, SessionEvent>;
}

interface RunOpResult {
  stored: StoredOp;
  counter: number;
  processed: number;
}

interface RunGroupWriteDeps {
  db?: OrgSqliteDb;
  prepare?: RunEventPreparer;
  observe?: RunEventObserver;
}

export function initialRunState(lastSeq: number, cachedSeq: number | undefined): RunGroupState {
  return {
    counter: Math.max(lastSeq, cachedSeq ?? 0),
    persistedMax: lastSeq,
    seqSeen: new Map(),
  };
}

export async function writeRunOp(
  executor: RunWriteExecutor,
  orgId: string,
  op: RunEventAppendOp,
  meta: RunGroupMeta | undefined,
  deps: RunGroupWriteDeps,
  state: RunGroupState,
): Promise<RunOpResult> {
  const threadId = op.threadId ?? meta?.threadId ?? '';
  const events = await prepareEvents(
    executor,
    deps.db,
    orgId,
    op.runId,
    threadId,
    op.events,
    deps.prepare,
  );
  const planned = await planEvents(executor, orgId, threadId, events, {
    runId: op.runId,
    advisorySeq: op.advisorySeq === true,
    existing: await findClientEvents(executor, orgId, clientKeysOf(threadId, events)),
    seqStored: state.seqSeen,
    counter: state.counter,
    persistedMax: state.persistedMax,
  });
  const built = await buildRows(executor, orgId, op.runId, planned.plan, meta);
  await insertRows(executor, built);
  await bumpThreads(executor, orgId, built);
  await updateRunSeq(executor, orgId, op.runId, planned.persistedMax, planned.entries.length);
  const stored: StoredOp = { stored: resolveEntries(planned.entries, built), threadId };
  observeOp(executor, op.runId, stored, deps.observe);
  state.counter = planned.counter;
  state.persistedMax = planned.persistedMax;
  for (const item of built) {
    const seq = item.row.seq;
    if (seq !== null && seq !== undefined) {
      state.seqSeen.set(seq, item.event);
    }
  }
  return {
    stored,
    counter: planned.counter,
    processed: planned.entries.length,
  };
}

async function prepareEvents(
  executor: RunWriteExecutor,
  db: OrgSqliteDb | undefined,
  orgId: string,
  runId: string,
  threadId: string,
  events: PendingSessionEvent[],
  prepare: RunEventPreparer | undefined,
): Promise<PendingSessionEvent[]> {
  const prepared = applyRunEventPreparer(db, prepare, runId, threadId, events);
  return stampFinalAnswer(executor, orgId, runId, prepared);
}

function clientKeysOf(threadId: string, events: PendingSessionEvent[]): ClientEventKey[] {
  const keys: ClientEventKey[] = [];
  for (const pending of events) {
    const clientEventId = clientEventIdOf(pending);
    if (clientEventId !== undefined) {
      keys.push({ threadId, clientEventId });
    }
  }
  return keys;
}

async function takeThreadSeq(
  executor: RunWriteExecutor,
  orgId: string,
  threadId: string,
  count: number,
): Promise<number> {
  const row = await executor
    .updateTable('threads')
    .set({ last_thread_seq: sql<number>`last_thread_seq + ${count}` })
    .where('org_id', '=', orgId)
    .where('id', '=', threadId)
    .returning('last_thread_seq')
    .executeTakeFirst();
  if (row === undefined) {
    throw new ThreadValidationException(`thread not found: ${threadId}`);
  }
  return row.last_thread_seq - count + 1;
}

async function buildRows(
  executor: RunWriteExecutor,
  orgId: string,
  runId: string,
  plan: PlannedEvent[],
  meta: RunGroupMeta | undefined,
): Promise<BuiltRunEvent[]> {
  const counts = new Map<string, number>();
  for (const item of plan) {
    counts.set(item.threadId, (counts.get(item.threadId) ?? 0) + 1);
  }
  const bases = new Map<string, number>();
  for (const [threadId, count] of counts) {
    bases.set(threadId, await takeThreadSeq(executor, orgId, threadId, count));
  }
  const agentId = meta?.agentId;
  const agentName = meta?.agentName;
  return plan.map((item) => {
    const threadSeq = bases.get(item.threadId) ?? 1;
    bases.set(item.threadId, threadSeq + 1);
    return buildRunEventRow({
      orgId,
      pending: item.pending,
      runId,
      threadId: item.threadId,
      now: item.now,
      seq: item.seq,
      threadSeq,
      ...(agentId ? { agentId } : {}),
      ...(agentName ? { agentName } : {}),
    });
  });
}

async function insertRows(executor: RunWriteExecutor, built: BuiltRunEvent[]): Promise<void> {
  for (let index = 0; index < built.length; index += RUN_EVENT_INSERT_CHUNK) {
    const chunk = built.slice(index, index + RUN_EVENT_INSERT_CHUNK).map((item) => item.row);
    await executor.insertInto('run_events').values(chunk).execute();
  }
}

async function bumpThreads(
  executor: RunWriteExecutor,
  orgId: string,
  built: BuiltRunEvent[],
): Promise<void> {
  const deltas = new Map<string, number>();
  for (const item of built) {
    if (item.row.conversational === 1) {
      deltas.set(item.row.thread_id, (deltas.get(item.row.thread_id) ?? 0) + 1);
    }
  }
  for (const [threadId, delta] of deltas) {
    await bumpThreadConversationCount(executor, orgId, threadId, delta);
  }
}

async function updateRunSeq(
  executor: RunWriteExecutor,
  orgId: string,
  runId: string,
  lastSeq: number,
  processed: number,
): Promise<void> {
  if (processed === 0) {
    return;
  }
  await executor
    .updateTable('runs')
    .set({
      last_seq: sql<number>`MAX(last_seq, ${lastSeq})`,
      updated_at: new Date().toISOString(),
    })
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .execute();
}

function resolveEntries(entries: PlannedEntry[], built: BuiltRunEvent[]): SessionEvent[] {
  const events = built.map((item) => item.event);
  const stored: SessionEvent[] = [];
  for (const entry of entries) {
    const event = entry.kind === 'existing' ? entry.event : events[entry.index];
    if (event) {
      stored.push(event);
    }
  }
  return stored;
}

function observeOp(
  executor: RunWriteExecutor,
  runId: string,
  stored: StoredOp,
  observe: RunEventObserver | undefined,
): void {
  if (!observe || stored.stored.length === 0) {
    return;
  }
  observe(executor, runId, stored.threadId, stored.stored);
}
