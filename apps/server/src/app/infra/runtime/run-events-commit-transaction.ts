import type { Transaction } from 'kysely';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { exitTransactionScope } from '../../domain/persistence/transaction-context.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import type { PendingCheckpoint, PendingCheckpointStore } from './pending-checkpoint.store.ts';
import { type RunWriteExecutor, requireRunTransactionExecutor } from './run-append-context.ts';
import type { RunEventBatchWriteDeps } from './run-events-batch-write.ts';
import { RunEventBatchFallbackError, writeRunEventBatch } from './run-events-batch-write.ts';
import type { OpOutcome, QueuedAppend, RunEventAppendOp } from './run-events-group-write.ts';
import { type SequentialWriteDeps, writeSequentialBatch } from './run-events-sequential-batch.ts';

export interface CommitTransactionDeps {
  orgId: string;
  transactions: OrgTransactionPort;
  checkpoints: PendingCheckpointStore;
  batchWrites: boolean;
  batch: RunEventBatchWriteDeps;
  sequential: SequentialWriteDeps;
}

interface BatchCheckpointFlush {
  taken: PendingCheckpoint[];
  dropRunIds: string[];
}

export async function writeRunEventsTransaction(
  deps: CommitTransactionDeps,
  batch: QueuedAppend[],
): Promise<Map<RunEventAppendOp, OpOutcome>> {
  if (!deps.batchWrites) {
    return flushWithinTransaction(deps, batch, (trx) =>
      writeSequentialBatch(trx, batch, deps.sequential),
    );
  }
  try {
    return await flushWithinTransaction(deps, batch, (trx) =>
      writeRunEventBatch(trx, deps.orgId, batch, deps.batch),
    );
  } catch (error) {
    if (!(error instanceof RunEventBatchFallbackError)) {
      throw error;
    }
    return flushWithinTransaction(deps, batch, (trx) =>
      writeSequentialBatch(trx, batch, deps.sequential),
    );
  }
}

async function flushWithinTransaction(
  deps: CommitTransactionDeps,
  batch: QueuedAppend[],
  write: (trx: Transaction<OrgDB>) => Promise<Map<RunEventAppendOp, OpOutcome>>,
): Promise<Map<RunEventAppendOp, OpOutcome>> {
  const taken: PendingCheckpoint[] = [];
  try {
    return await exitTransactionScope(() =>
      deps.transactions.runInTransaction(deps.orgId, async () => {
        const trx = requireRunTransactionExecutor(deps.orgId);
        const outcomes = await write(trx);
        const flushed = await flushBatchCheckpoints(trx, batch, outcomes, deps.checkpoints);
        taken.push(...flushed.taken);
        if (flushed.dropRunIds.length > 0) {
          deps.transactions.afterCommit(deps.orgId, () =>
            deps.checkpoints.drop(flushed.dropRunIds),
          );
        }
        return outcomes;
      }),
    );
  } catch (error) {
    deps.checkpoints.restore(taken);
    throw error;
  }
}

async function flushBatchCheckpoints(
  executor: RunWriteExecutor,
  batch: readonly QueuedAppend[],
  outcomes: Map<RunEventAppendOp, OpOutcome>,
  checkpoints: PendingCheckpointStore,
): Promise<BatchCheckpointFlush> {
  const flushRunIds = new Set<string>();
  const dropRunIds = new Set<string>();
  for (const entry of batch) {
    const outcome = outcomes.get(entry.op);
    if (outcome === undefined) {
      continue;
    }
    if (!outcome.ok) {
      if (isLeaseStale(outcome.error)) {
        dropRunIds.add(entry.op.runId);
      }
      continue;
    }
    const pending = checkpoints.pendingOf(entry.op.runId);
    if (pending === undefined || pending.engSeq === undefined) {
      continue;
    }
    if (entry.op.events.some((event) => event.engSeq === pending.engSeq)) {
      flushRunIds.add(entry.op.runId);
    }
  }
  for (const runId of dropRunIds) {
    flushRunIds.delete(runId);
  }
  const taken = await checkpoints.flush(executor, flushRunIds);
  return { taken, dropRunIds: [...dropRunIds] };
}

function isLeaseStale(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'lease_stale';
}
