import type { SessionEvent } from '@harnesys/studio-shared';
import type { AskBudget } from './budget-extend.ts';
export interface PendingHitl {
  askId: string;
  runId?: string;
  schema: unknown;
  source: string;
  prompt?: string;
  agentName?: string;
  budget?: AskBudget;
  tool?: {
    name: string;
    input: unknown;
    toolCallId: string;
    subject?: {
      file?: {
        path: string;
        action: 'read' | 'edit';
      };
    };
  };
}
const CLOSING_EVENT_TYPES = new Set([
  'done',
  'error',
  'run.completed',
  'run.failed',
  'run.cancelled',
]);
const cache = new WeakMap<SessionEvent[], PendingHitl | null>();

export function pendingHitl(events: SessionEvent[]): PendingHitl | null {
  if (cache.has(events)) {
    return cache.get(events) ?? null;
  }
  const result = computePendingHitl(events);
  cache.set(events, result);
  return result;
}

function computePendingHitl(events: SessionEvent[]): PendingHitl | null {
  const childRunIds = new Set<string>();
  for (const ev of events) {
    if (ev.type === 'agent.spawned') {
      childRunIds.add(ev.spawnId);
    } else if (ev.type === 'map.item.started') {
      childRunIds.add(ev.workerId);
    }
  }
  const closedRunIds = new Set<string>();
  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i];
    if (!ev) {
      continue;
    }
    if (CLOSING_EVENT_TYPES.has(ev.type) || ev.type === 'hitl.answer') {
      if (ev.runId === undefined) {
        return null;
      }
      closedRunIds.add(ev.runId);
      continue;
    }
    if (ev.type === 'ask') {
      if (skipAsk(ev, childRunIds, closedRunIds)) {
        continue;
      }
      return ev;
    }
  }
  return null;
}

function skipAsk(
  event: { source: string; runId?: string },
  childRunIds: ReadonlySet<string>,
  closedRunIds: ReadonlySet<string>,
): boolean {
  if (event.source === 'agent_change') {
    return true;
  }
  if (event.runId === undefined) {
    return false;
  }
  return childRunIds.has(event.runId) || closedRunIds.has(event.runId);
}
