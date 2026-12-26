import type { SessionEvent } from '@harnesys/studio-shared';
import { TERMINAL_EVENT_TYPES } from '@/entities/session';

/** Hidden workflow step threads never surface in desk, inbox, search or pickers. */
export function isHiddenWorkflowThread(thread: { kind: string }): boolean {
  return thread.kind === 'workflow';
}

const waitingCache = new WeakMap<SessionEvent[], boolean>();

export function isWaiting(events: SessionEvent[]): boolean {
  const cached = waitingCache.get(events);
  if (cached !== undefined) {
    return cached;
  }
  const result = computeIsWaiting(events);
  waitingCache.set(events, result);
  return result;
}

function computeIsWaiting(events: SessionEvent[]): boolean {
  const closedRunIds = new Set<string>();
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i];
    if (event.type === 'text-delta' || event.type === 'reasoning-delta') {
      continue;
    }
    if (
      TERMINAL_EVENT_TYPES.has(event.type) ||
      event.type === 'hitl.answer' ||
      event.type === 'wait.resumed'
    ) {
      if (event.runId === undefined) {
        return false;
      }
      closedRunIds.add(event.runId);
      continue;
    }
    if (event.type === 'ask' || event.type === 'wait.started') {
      if (event.runId !== undefined && closedRunIds.has(event.runId)) {
        continue;
      }
      return true;
    }
  }
  return false;
}
