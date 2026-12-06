import {
  type Event,
  isDurableBoundaryCommit,
  isTerminalSnapshotStatus,
  type Snapshot,
} from 'harnesys';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { CheckpointSink } from './checkpoint-sink.ts';
import { PendingCheckpointStore, pendingCheckpointOf } from './pending-checkpoint.store.ts';
import { requireRunTransactionExecutor } from './run-append-context.ts';

export class ImmediateCheckpointSink implements CheckpointSink {
  constructor(
    private readonly orgId: string,
    private readonly transactions: OrgTransactionPort,
    private readonly checkpoints: PendingCheckpointStore,
  ) {}

  async commit(sessionId: string, snapshot: Snapshot, events: readonly Event[]): Promise<void> {
    if (isTerminalSnapshotStatus(snapshot.status)) {
      await this.transactions.runInTransaction(this.orgId, async () => {
        await this.checkpoints.delete(requireRunTransactionExecutor(this.orgId), snapshot.runId);
      });
      return;
    }
    if (!isDurableBoundaryCommit(snapshot, events)) {
      return;
    }
    await this.transactions.runInTransaction(this.orgId, async () => {
      await this.checkpoints.upsert(
        requireRunTransactionExecutor(this.orgId),
        pendingCheckpointOf(sessionId, snapshot, events),
      );
    });
  }
}

export function immediateCheckpointSinkOf(
  orgId: string,
  transactions: OrgTransactionPort,
): ImmediateCheckpointSink {
  return new ImmediateCheckpointSink(orgId, transactions, new PendingCheckpointStore(orgId));
}
