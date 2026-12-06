import type { Event, Snapshot } from './snapshot.ts';

export const RUN_TERMINAL_STATUSES: ReadonlySet<string> = new Set([
  'completed',
  'failed',
  'cancelled',
  'dead_lettered',
]);

export const TERMINAL_SNAPSHOT_STATUSES: ReadonlySet<string> = new Set([
  ...RUN_TERMINAL_STATUSES,
  'budget_exceeded',
  'timed_out',
]);

const BOUNDARY_EVENT_TYPES: ReadonlySet<string> = new Set([
  'model.completed',
  'compaction.completed',
  'tool.completed',
  'tool.failed',
  'tool.skipped',
]);

export function isTerminalSnapshotStatus(status: string): boolean {
  return TERMINAL_SNAPSHOT_STATUSES.has(status);
}

export function isDurableBoundaryCommit(snapshot: Snapshot, events: readonly Event[]): boolean {
  return (
    isTerminalSnapshotStatus(snapshot.status) ||
    snapshot.cursor.interrupt !== undefined ||
    events.some((event) => BOUNDARY_EVENT_TYPES.has(event.type))
  );
}
