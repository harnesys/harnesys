import { RUN_TERMINAL_STATUSES, type RunLifecycleStatus } from 'harnesys';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { PendingCheckpointStore } from './pending-checkpoint.store.ts';
import type { RunWriteExecutor } from './run-append-context.ts';

export interface TransitionCheckpointDeps {
  orgId: string;
  transactions: OrgTransactionPort;
  checkpoints: PendingCheckpointStore;
}

export async function writeTransitionCheckpoint(
  executor: RunWriteExecutor,
  runId: string,
  to: RunLifecycleStatus,
  deps: TransitionCheckpointDeps,
): Promise<void> {
  if (to === 'needs_input' || to === 'waiting') {
    const pending = deps.checkpoints.pendingOf(runId);
    if (pending === undefined) {
      return;
    }
    await deps.checkpoints.upsert(executor, pending);
    deps.transactions.afterCommit(deps.orgId, () => deps.checkpoints.clearIfSame(pending));
    return;
  }
  if (RUN_TERMINAL_STATUSES.has(to)) {
    const run = await executor
      .selectFrom('runs')
      .select('parent_run_id')
      .where('org_id', '=', deps.orgId)
      .where('run_id', '=', runId)
      .executeTakeFirst();
    const keepSnapshot = to !== 'completed' && run?.parent_run_id != null;
    if (!keepSnapshot) {
      await deps.checkpoints.delete(executor, runId);
    }
    deps.transactions.afterCommit(deps.orgId, () => deps.checkpoints.drop([runId]));
  }
}
