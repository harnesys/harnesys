import type { Thread } from '@/entities/thread';

const LIVE_RUN_STATUSES = new Set(['queued', 'running', 'waiting', 'needs_input']);

export function isThreadActive(thread: Thread, runningIds: readonly string[]): boolean {
  const status = thread.activeRun?.status;
  return runningIds.includes(thread.id) || (status !== undefined && LIVE_RUN_STATUSES.has(status));
}

export function compareThreadOrder(
  a: Thread,
  b: Thread,
  isActive?: (thread: Thread) => boolean,
): number {
  const activeDelta = Number(isActive?.(b) ?? false) - Number(isActive?.(a) ?? false);
  if (activeDelta !== 0) {
    return activeDelta;
  }
  const pinDelta = Number(b.pinned === true) - Number(a.pinned === true);
  if (pinDelta !== 0) {
    return pinDelta;
  }
  return b.updatedAt.localeCompare(a.updatedAt);
}

export function sortThreadsByActivity(
  threads: readonly Thread[],
  isActive: (thread: Thread) => boolean,
): Thread[] {
  return [...threads].sort((a, b) => compareThreadOrder(a, b, isActive));
}
