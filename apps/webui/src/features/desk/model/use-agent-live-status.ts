import type { SessionEvent } from '@harnesys/studio-shared';
import { useShallow } from 'zustand/react/shallow';
import type { AgentStatus } from '@/entities/agent';
import { TERMINAL_EVENT_TYPES, useSessionStore } from '@/entities/session';
import { useThreadStore } from '@/entities/thread';
import { isWaiting } from './waiting-state';

export { isWaiting };
export function useAgentLiveStatus(agentId: string): AgentStatus {
  const threads = useThreadStore(
    useShallow((state) =>
      state.items.filter((item) => item.agentId === agentId && item.kind !== 'workflow'),
    ),
  );
  return useSessionStore((state) => {
    let running = false;
    for (const thread of threads) {
      if (state.activeRuns[thread.id] || thread.activeRunId) {
        running = true;
      }
      const events = state.events[thread.id];
      if (events !== undefined && isWaiting(events)) {
        return 'waiting';
      }
      if (!state.activeRuns[thread.id] && events !== undefined && hasRunningSession(events)) {
        running = true;
      }
    }
    return running ? 'running' : 'idle';
  });
}
export function useAgentHasUnread(agentId: string): boolean {
  return useThreadStore((state) =>
    state.forAgent(agentId).some((item) => item.kind !== 'workflow' && item.unread),
  );
}
export function useThreadWaiting(threadId: string | null): boolean {
  return useSessionStore((state) => {
    if (!threadId) {
      return false;
    }
    return isWaiting(state.events[threadId] ?? []);
  });
}

const runningSessionCache = new WeakMap<SessionEvent[], boolean>();

function hasRunningSession(events: SessionEvent[]): boolean {
  const cached = runningSessionCache.get(events);
  if (cached !== undefined) {
    return cached;
  }
  const result = events.length > 0 && !events.some((e) => TERMINAL_EVENT_TYPES.has(e.type));
  runningSessionCache.set(events, result);
  return result;
}
