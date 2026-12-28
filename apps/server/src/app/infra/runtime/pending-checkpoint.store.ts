import type { Event, Snapshot } from 'harnesys';
import type { RunWriteExecutor } from './run-append-context.ts';

export interface PendingCheckpoint {
  runId: string;
  sessionId: string;
  snapshot: Snapshot;
  snapshotJson?: string;
  status: string;
  runtimeVersion: string;
  engSeq: number | undefined;
}

export function pendingCheckpointOf(
  sessionId: string,
  snapshot: Snapshot,
  events: readonly Event[],
): PendingCheckpoint {
  return {
    runId: snapshot.runId,
    sessionId,
    snapshot: { ...snapshot, state: detachSnapshotState(snapshot.state) },
    status: snapshot.status,
    runtimeVersion: snapshot.runtimeVersion,
    engSeq: engSeqOf(events, snapshot.sequence),
  };
}

function detachSnapshotState(state: Record<string, unknown>): Record<string, unknown> {
  if (state === null || typeof state !== 'object') {
    return state;
  }
  const copy: Record<string, unknown> = { ...state };
  if (Array.isArray(copy.messages)) {
    copy.messages = [...copy.messages];
  }
  return copy;
}

function serializeSnapshot(entry: PendingCheckpoint): string {
  if (entry.snapshotJson === undefined) {
    entry.snapshotJson = JSON.stringify(entry.snapshot);
  }
  return entry.snapshotJson;
}

function engSeqOf(events: readonly Event[], fallback: number): number | undefined {
  for (const event of events) {
    const value = event.metadata?.engSeq;
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }
  }
  return Number.isFinite(fallback) ? fallback : undefined;
}

export class PendingCheckpointStore {
  private readonly pending = new Map<string, PendingCheckpoint>();

  constructor(private readonly orgId: string) {}

  register(entry: PendingCheckpoint): void {
    this.pending.set(entry.runId, entry);
  }

  pendingOf(runId: string): PendingCheckpoint | undefined {
    return this.pending.get(runId);
  }

  take(runIds: Iterable<string>): PendingCheckpoint[] {
    const taken: PendingCheckpoint[] = [];
    for (const runId of new Set(runIds)) {
      const entry = this.pending.get(runId);
      if (entry === undefined) {
        continue;
      }
      this.pending.delete(runId);
      taken.push(entry);
    }
    return taken;
  }

  restore(entries: readonly PendingCheckpoint[]): void {
    for (const entry of entries) {
      if (!this.pending.has(entry.runId)) {
        this.pending.set(entry.runId, entry);
      }
    }
  }

  clearIfSame(entry: PendingCheckpoint): void {
    if (this.pending.get(entry.runId) === entry) {
      this.pending.delete(entry.runId);
    }
  }

  drop(runIds: Iterable<string>): void {
    for (const runId of new Set(runIds)) {
      this.pending.delete(runId);
    }
  }

  async flush(executor: RunWriteExecutor, runIds: Iterable<string>): Promise<PendingCheckpoint[]> {
    const taken = this.take(runIds);
    try {
      for (const entry of taken) {
        await this.upsert(executor, entry);
      }
    } catch (error) {
      this.restore(taken);
      throw error;
    }
    return taken;
  }

  async upsert(executor: RunWriteExecutor, entry: PendingCheckpoint): Promise<void> {
    const values = {
      org_id: this.orgId,
      run_id: entry.runId,
      session_id: entry.sessionId,
      snapshot: serializeSnapshot(entry),
      status: entry.status,
      runtime_version: entry.runtimeVersion,
      updated_at: Date.now(),
    };
    await executor
      .insertInto('run_snapshots')
      .values(values)
      .onConflict((conflict) =>
        conflict.columns(['org_id', 'run_id']).doUpdateSet({
          session_id: values.session_id,
          snapshot: values.snapshot,
          status: values.status,
          runtime_version: values.runtime_version,
          updated_at: values.updated_at,
        }),
      )
      .execute();
  }

  async delete(executor: RunWriteExecutor, runId: string): Promise<void> {
    await executor
      .deleteFrom('run_snapshots')
      .where('org_id', '=', this.orgId)
      .where('run_id', '=', runId)
      .execute();
  }
}
