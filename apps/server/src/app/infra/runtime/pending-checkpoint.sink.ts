import {
  type Event,
  isDurableBoundaryCommit,
  isTerminalSnapshotStatus,
  type Snapshot,
} from 'harnesys';
import type { CheckpointSink } from './checkpoint-sink.ts';
import { type PendingCheckpointStore, pendingCheckpointOf } from './pending-checkpoint.store.ts';

export class PendingCheckpointSink implements CheckpointSink {
  constructor(private readonly checkpoints: PendingCheckpointStore) {}

  commit(sessionId: string, snapshot: Snapshot, events: readonly Event[]): void {
    if (isTerminalSnapshotStatus(snapshot.status)) {
      return;
    }
    if (!isDurableBoundaryCommit(snapshot, events)) {
      return;
    }
    this.checkpoints.register(pendingCheckpointOf(sessionId, snapshot, events));
  }
}
