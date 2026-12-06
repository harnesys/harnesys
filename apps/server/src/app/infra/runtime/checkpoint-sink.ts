import type { Event, Snapshot } from 'harnesys';

export interface CheckpointSink {
  commit(sessionId: string, snapshot: Snapshot, events: readonly Event[]): Promise<void> | void;
}
