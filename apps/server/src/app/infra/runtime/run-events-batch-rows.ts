import { type BuiltRunEvent, buildRunEventRow } from './run-events-append.ts';
import {
  BatchAllocationMissingError,
  type RunEventRunAllocation,
} from './run-events-batch-alloc.ts';
import type { PlannedEvent } from './run-events-group-plan.ts';

export interface BatchSequenceOp {
  readonly runId: string;
  readonly explicitThreadId: string | undefined;
  count: number;
  plan: PlannedEvent[];
  threadId: string | undefined;
  agentId: string | undefined;
  agentName: string | undefined;
  lastSeq: number | undefined;
  built: BuiltRunEvent[];
}

export function assignSequences(
  ops: readonly BatchSequenceOp[],
  runs: Map<string, RunEventRunAllocation>,
  threads: Map<string, number>,
): void {
  const threadBases = threadBasesOf(ops, runs, threads);
  for (const op of ops) {
    assignOpSequences(op, runs, threadBases);
  }
}

function threadBasesOf(
  ops: readonly BatchSequenceOp[],
  runs: Map<string, RunEventRunAllocation>,
  threads: Map<string, number>,
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const op of ops) {
    const run = runs.get(op.runId);
    if (run === undefined) {
      throw new BatchAllocationMissingError(`run ${op.runId} allocation is missing`);
    }
    op.threadId = op.explicitThreadId ?? run.threadId;
    op.agentId = run.agentId ?? undefined;
    op.agentName = run.agentName;
    totals.set(op.threadId, (totals.get(op.threadId) ?? 0) + op.count);
  }
  const bases = new Map<string, number>();
  for (const [threadId, total] of totals) {
    const last = threads.get(threadId);
    if (last === undefined) {
      throw new BatchAllocationMissingError(`thread ${threadId} allocation is missing`);
    }
    bases.set(threadId, last - total + 1);
  }
  return bases;
}

function assignOpSequences(
  op: BatchSequenceOp,
  runs: Map<string, RunEventRunAllocation>,
  threadBases: Map<string, number>,
): void {
  const run = runs.get(op.runId);
  if (run === undefined || op.threadId === undefined) {
    throw new BatchAllocationMissingError(`run ${op.runId} allocation is incomplete`);
  }
  let seq = run.lastSeq - op.count + 1;
  let threadSeq = threadBases.get(op.threadId) ?? 1;
  for (const item of op.plan) {
    item.seq = seq;
    item.threadId = op.threadId;
    item.threadSeq = threadSeq;
    seq += 1;
    threadSeq += 1;
  }
  op.lastSeq = run.lastSeq;
}

export function buildBatchRows(orgId: string, ops: readonly BatchSequenceOp[]): BuiltRunEvent[] {
  const built: BuiltRunEvent[] = [];
  for (const op of ops) {
    const eventRows = op.plan.map((item) =>
      buildRunEventRow({
        orgId,
        pending: item.pending,
        runId: op.runId,
        threadId: item.threadId,
        now: item.now,
        seq: item.seq,
        threadSeq: item.threadSeq,
        ...(op.agentId === undefined ? {} : { agentId: op.agentId }),
        ...(op.agentName === undefined ? {} : { agentName: op.agentName }),
      }),
    );
    op.built = eventRows;
    built.push(...eventRows);
  }
  return built;
}
