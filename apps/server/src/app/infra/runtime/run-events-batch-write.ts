import type { PendingSessionEvent, SessionEvent } from 'harnesys';
import type { Transaction } from 'kysely';
import { isForeignKeyViolation, isUniqueViolation } from '../persistence/db-constraint.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import type { RunWriteExecutor } from './run-append-context.ts';
import {
  type ClientEventKey,
  clientEventIdOf,
  findClientEvents,
  isConversationalEventType,
  type RunEventObserver,
  seqOf,
} from './run-events-append.ts';
import {
  allocateRunEventSequences,
  BatchAllocationMissingError,
} from './run-events-batch-alloc.ts';
import { insertRunEventRows } from './run-events-batch-insert.ts';
import { assignSequences, type BatchSequenceOp, buildBatchRows } from './run-events-batch-rows.ts';
import { stampFinalAnswer } from './run-events-final-answer.ts';
import { type PlannedEntry, planEvents } from './run-events-group-plan.ts';
import { preflightRuns, type RunPreflightRow } from './run-events-group-preflight.ts';
import {
  initialRunState,
  type OpOutcome,
  type QueuedAppend,
  type RunEventAppendOp,
  type RunGroupWriteDeps,
  resolveEntries,
  type StoredOp,
  stampRunStartLocators,
} from './run-events-group-write.ts';
import { type SequentialWriteDeps, writeSequentialOps } from './run-events-sequential-batch.ts';

export class RunEventBatchFallbackError extends Error {}

interface PreparedBatchOp extends BatchSequenceOp {
  entry: QueuedAppend;
  events: PendingSessionEvent[];
  entries: PlannedEntry[];
  state: ReturnType<typeof initialRunState>;
  now: number;
  conversational: number;
}

interface PreparedBatch {
  outcomes: Map<RunEventAppendOp, OpOutcome>;
  rows: Map<string, RunPreflightRow>;
  prepared: PreparedBatchOp[];
  sequential: QueuedAppend[];
}

interface PlanContext {
  trx: Transaction<OrgDB>;
  orgId: string;
  rows: Map<string, RunPreflightRow>;
  existing: Map<string, SessionEvent>;
  outcomes: Map<RunEventAppendOp, OpOutcome>;
}

export interface RunEventBatchWriteDeps extends RunGroupWriteDeps {
  cachedSeq: (runId: string) => number | undefined;
  bumpSeq: (runId: string, seq: number) => void;
}

function requiresPreflight(
  batch: readonly QueuedAppend[],
  runCounts: ReadonlyMap<string, number>,
  deps: RunEventBatchWriteDeps,
): boolean {
  if (deps.prepare !== undefined) {
    return true;
  }
  return batch.some((entry) => {
    if ((runCounts.get(entry.op.runId) ?? 0) > 1) {
      return true;
    }
    return entry.op.events.some(
      (event) => seqOf(event) !== 0 || clientEventIdOf(event) !== undefined,
    );
  });
}

function canBatch(entry: QueuedAppend, row: RunPreflightRow | undefined): boolean {
  return row !== undefined && entry.op.events.every((event) => seqOf(event) === 0);
}

function clientKeysOf(prepared: readonly PreparedBatchOp[]): ClientEventKey[] {
  const keys: ClientEventKey[] = [];
  for (const op of prepared) {
    const threadId = op.threadId;
    if (threadId === undefined) {
      continue;
    }
    for (const event of op.events) {
      const clientEventId = clientEventIdOf(event);
      if (clientEventId !== undefined) {
        keys.push({ threadId, clientEventId });
      }
    }
  }
  return keys;
}

export async function writeRunEventBatch(
  trx: Transaction<OrgDB>,
  orgId: string,
  batch: QueuedAppend[],
  deps: RunEventBatchWriteDeps,
): Promise<Map<RunEventAppendOp, OpOutcome>> {
  const prepared = await prepareBatch(trx, orgId, batch, deps);
  const allocating = prepared.prepared.filter(
    (op) => !prepared.outcomes.has(op.entry.op) && op.count > 0,
  );
  await writeAllocatingBatch(trx, orgId, allocating);
  await finalizePrepared(trx, prepared.prepared, deps, prepared.outcomes);
  await writeSequentialOps(trx, prepared.sequential, sequentialDeps(orgId, deps), {
    rows: prepared.rows,
    outcomes: prepared.outcomes,
    savepointPrefix: 'run_event_op',
  });
  return prepared.outcomes;
}

async function prepareBatch(
  trx: Transaction<OrgDB>,
  orgId: string,
  batch: QueuedAppend[],
  deps: RunEventBatchWriteDeps,
): Promise<PreparedBatch> {
  const outcomes = new Map<RunEventAppendOp, OpOutcome>();
  const runCounts = new Map<string, number>();
  for (const entry of batch) {
    runCounts.set(entry.op.runId, (runCounts.get(entry.op.runId) ?? 0) + 1);
  }
  const preflightRan = requiresPreflight(batch, runCounts, deps);
  const rows = preflightRan
    ? await preflightRuns(trx, orgId, batch, outcomes)
    : new Map<string, RunPreflightRow>();
  const sequential: QueuedAppend[] = [];
  const prepared: PreparedBatchOp[] = [];
  for (const entry of batch) {
    if (outcomes.has(entry.op)) {
      continue;
    }
    const row = rows.get(entry.op.runId);
    if (preflightRan && (deps.prepare !== undefined || !canBatch(entry, row))) {
      sequential.push(entry);
      continue;
    }
    prepared.push(preparedOpOf(entry, row, deps));
  }
  const keys = clientKeysOf(prepared);
  const existing =
    keys.length === 0 ? new Map<string, SessionEvent>() : await findClientEvents(trx, orgId, keys);
  const context: PlanContext = { trx, orgId, rows, existing, outcomes };
  for (const op of prepared) {
    await planPreparedOp(op, context);
  }
  return { outcomes, rows, prepared, sequential };
}

async function planPreparedOp(op: PreparedBatchOp, context: PlanContext): Promise<void> {
  op.threadId = op.threadId ?? context.rows.get(op.runId)?.threadId;
  try {
    const events = await stampFinalAnswer(context.trx, context.orgId, op.runId, op.entry.op.events);
    op.events = events;
    const planned = await planEvents(context.trx, context.orgId, op.threadId ?? '', events, {
      runId: op.runId,
      advisorySeq: op.entry.op.advisorySeq === true,
      existing: context.existing,
      seqStored: op.state.seqSeen,
      counter: op.state.counter,
      persistedMax: op.state.persistedMax,
    });
    op.entries = planned.entries;
    op.plan = planned.plan;
    op.count = planned.plan.length;
    op.conversational = planned.plan.filter((item) =>
      isConversationalEventType(item.pending.type),
    ).length;
  } catch (error) {
    context.outcomes.set(op.entry.op, { ok: false, error });
  }
}

function preparedOpOf(
  entry: QueuedAppend,
  row: RunPreflightRow | undefined,
  deps: RunEventBatchWriteDeps,
): PreparedBatchOp {
  return {
    entry,
    runId: entry.op.runId,
    explicitThreadId: entry.op.threadId,
    events: entry.op.events,
    entries: [],
    plan: [],
    threadId: entry.op.threadId ?? row?.threadId,
    agentId: row?.agentId ?? undefined,
    agentName: row?.agentName,
    state: initialRunState(row?.lastSeq ?? 0, deps.cachedSeq(entry.op.runId)),
    now: Date.now(),
    count: 0,
    conversational: 0,
    lastSeq: undefined,
    built: [],
  };
}

async function writeAllocatingBatch(
  trx: Transaction<OrgDB>,
  orgId: string,
  ops: readonly PreparedBatchOp[],
): Promise<void> {
  if (ops.length === 0) {
    return;
  }
  const inputs = ops.map((op) => ({
    runId: op.runId,
    threadId: op.explicitThreadId ?? null,
    count: op.count,
    conversational: op.conversational,
    leaseEpoch: op.entry.op.expectedEpoch ?? null,
  }));
  try {
    const allocation = await allocateRunEventSequences(
      trx,
      orgId,
      inputs,
      new Date().toISOString(),
    );
    assignSequences(ops, allocation.runs, allocation.threads);
    const rows = buildBatchRows(orgId, ops);
    await insertRunEventRows(trx, rows);
    await stampRunStartLocators(trx, orgId, rows);
  } catch (error) {
    if (
      !(error instanceof BatchAllocationMissingError) &&
      !isUniqueViolation(error) &&
      !isForeignKeyViolation(error)
    ) {
      throw error;
    }
    throw new RunEventBatchFallbackError(
      error instanceof Error ? error.message : 'run event batch write failed',
      { cause: error },
    );
  }
}

async function finalizePrepared(
  trx: Transaction<OrgDB>,
  prepared: readonly PreparedBatchOp[],
  deps: RunEventBatchWriteDeps,
  outcomes: Map<RunEventAppendOp, OpOutcome>,
): Promise<void> {
  for (const op of prepared) {
    if (outcomes.has(op.entry.op)) {
      continue;
    }
    const value: StoredOp = {
      stored: resolveEntries(op.entries, op.built),
      threadId: op.threadId ?? '',
    };
    await observeStored(trx, op.runId, value, deps.observe);
    if (op.lastSeq !== undefined) {
      deps.bumpSeq(op.runId, op.lastSeq);
    }
    outcomes.set(op.entry.op, { ok: true, value });
  }
}

async function observeStored(
  trx: Transaction<OrgDB>,
  runId: string,
  value: StoredOp,
  observe: RunEventObserver | undefined,
): Promise<void> {
  if (observe === undefined || value.stored.length === 0) {
    return;
  }
  await Promise.resolve(observe(trx as RunWriteExecutor, runId, value.threadId, value.stored));
}

function sequentialDeps(orgId: string, deps: RunEventBatchWriteDeps): SequentialWriteDeps {
  return {
    orgId,
    cachedSeq: deps.cachedSeq,
    bumpSeq: deps.bumpSeq,
    ...(deps.prepare === undefined ? {} : { prepare: deps.prepare }),
    ...(deps.observe === undefined ? {} : { observe: deps.observe }),
  };
}
