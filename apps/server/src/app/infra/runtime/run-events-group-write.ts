import { codedRunError, type PendingSessionEvent, type SessionEvent } from 'harnesys';
import { sql } from 'kysely';
import { ThreadValidationException } from '../../domain/thread/thread.error.ts';
import { bumpThreadConversationCount } from '../org-sqlite/thread-conversation-count.ts';
import type { RunWriteExecutor } from './run-append-context.ts';
import {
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
import { setRunStartThreadSeq } from './sqlite-run-records.ts';

const RUN_EVENT_INSERT_CHUNK = 100;

export interface RunEventWriteOp {
  runId: string;
  threadId?: string;
  advisorySeq?: boolean;
  expectedEpoch?: number;
  events: PendingSessionEvent[];
}

export interface RunEventAppendOp extends RunEventWriteOp {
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

export interface RunGroupWriteDeps {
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

export interface RunOpWrite {
  executor: RunWriteExecutor;
  orgId: string;
  op: RunEventWriteOp;
  meta: RunGroupMeta | undefined;
  deps: RunGroupWriteDeps;
  state: RunGroupState;
}

export async function writeRunOp(input: RunOpWrite): Promise<RunOpResult> {
  const { executor, orgId, op, meta, deps, state } = input;
  const threadId = op.threadId ?? meta?.threadId ?? '';
  const prepared =
    deps.prepare === undefined
      ? op.events
      : await deps.prepare(executor, orgId, op.runId, threadId, op.events);
  const events = await stampFinalAnswer(executor, orgId, op.runId, prepared);
  const planned = await planEvents(executor, orgId, threadId, events, {
    runId: op.runId,
    advisorySeq: op.advisorySeq === true,
    existing: await findClientEvents(executor, orgId, clientKeysOf(threadId, events)),
    seqStored: state.seqSeen,
    counter: state.counter,
    persistedMax: state.persistedMax,
  });
  const authoritative =
    planned.plan.length > 0 && !op.advisorySeq && planned.plan.every((item) => item.preassigned);
  let counter = planned.counter;
  let persistedMax = planned.persistedMax;
  if (authoritative) {
    const requested = Math.max(...planned.plan.map((item) => item.seq));
    const last = await extendRunSeq(executor, orgId, op.runId, requested);
    counter = Math.max(counter, last);
    persistedMax = Math.max(persistedMax, last);
  } else {
    const allocation = await allocateRunSeq(
      executor,
      orgId,
      op.runId,
      planned.plan.length,
      op.expectedEpoch,
    );
    if (allocation !== null) {
      planned.plan.forEach((item, index) => {
        item.seq = allocation.base + index;
      });
      counter = allocation.last;
      persistedMax = allocation.last;
    }
  }
  const built = await buildRows(executor, orgId, op.runId, planned.plan, meta);
  await insertRows(executor, built);
  await stampRunStartLocators(executor, orgId, built);
  await bumpThreads(executor, orgId, built);
  const stored: StoredOp = { stored: resolveEntries(planned.entries, built), threadId };
  await observeOp(executor, op.runId, stored, deps.observe);
  state.counter = counter;
  state.persistedMax = persistedMax;
  for (const item of built) {
    const seq = item.row.seq;
    if (seq !== null && seq !== undefined) {
      state.seqSeen.set(seq, item.event);
    }
  }
  return {
    stored,
    counter,
    processed: planned.entries.length,
  };
}

async function allocateRunSeq(
  executor: RunWriteExecutor,
  orgId: string,
  runId: string,
  count: number,
  expectedEpoch: number | undefined,
): Promise<{ base: number; last: number } | null> {
  if (count === 0) {
    return null;
  }
  let query = executor
    .updateTable('runs')
    .set({
      last_seq: sql<number>`last_seq + ${count}`,
      updated_at: new Date().toISOString(),
    })
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId);
  if (expectedEpoch !== undefined) {
    query = query.where('lease_epoch', '=', expectedEpoch).where('status', '=', 'running');
  }
  const row = await query.returning('last_seq').executeTakeFirst();
  if (row === undefined) {
    if (expectedEpoch !== undefined) {
      throw codedRunError('lease_stale', `run ${runId} epoch ${expectedEpoch} is stale`);
    }
    throw codedRunError('unknown_run', `run ${runId} not found`);
  }
  return { base: row.last_seq - count + 1, last: row.last_seq };
}

async function extendRunSeq(
  executor: RunWriteExecutor,
  orgId: string,
  runId: string,
  requested: number,
): Promise<number> {
  const row = await executor
    .updateTable('runs')
    .set({
      last_seq: sql<number>`case when last_seq < ${requested} then ${requested} else last_seq end`,
      updated_at: new Date().toISOString(),
    })
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .returning('last_seq')
    .executeTakeFirst();
  if (row === undefined) {
    throw codedRunError('unknown_run', `run ${runId} not found`);
  }
  return row.last_seq;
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

export async function stampRunStartLocators(
  executor: RunWriteExecutor,
  orgId: string,
  built: readonly BuiltRunEvent[],
): Promise<void> {
  const starts = new Map<string, number>();
  for (const item of built) {
    const current = starts.get(item.row.run_id);
    if (current === undefined || item.row.thread_seq < current) {
      starts.set(item.row.run_id, item.row.thread_seq);
    }
  }
  for (const [runId, startThreadSeq] of starts) {
    await setRunStartThreadSeq(executor, orgId, runId, startThreadSeq);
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

export function resolveEntries(entries: PlannedEntry[], built: BuiltRunEvent[]): SessionEvent[] {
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

async function observeOp(
  executor: RunWriteExecutor,
  runId: string,
  stored: StoredOp,
  observe: RunEventObserver | undefined,
): Promise<void> {
  if (!observe || stored.stored.length === 0) {
    return;
  }
  await observe(executor, runId, stored.threadId, stored.stored);
}
