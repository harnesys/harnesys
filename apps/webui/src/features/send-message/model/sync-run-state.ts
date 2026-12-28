import type { ThreadActiveRun } from '@harnesys/studio-shared';
import { useSessionStore } from '@/entities/session';

const TERMINAL_STATUSES = new Set(['completed', 'failed', 'cancelled', 'dead_lettered']);

export function syncRunStateFromThread(threadId: string, activeRun: ThreadActiveRun | null): void {
  const session = useSessionStore.getState();
  const tracked = session.activeRuns[threadId];

  if (activeRun !== null && !TERMINAL_STATUSES.has(activeRun.status)) {
    // A summary fetched before the run finished can arrive after its terminal
    // frame; never re-arm a run that already settled locally (including events
    // still waiting in the coalesced frame buffer).
    if (activeRun.runId && session.hasTerminalEvent(threadId, activeRun.runId)) {
      if (tracked?.runId === activeRun.runId) {
        session.finishRun(threadId, activeRun.runId);
      }
      return;
    }
    if (!tracked || tracked.runId !== activeRun.runId) {
      session.startRun(threadId, new AbortController(), activeRun.runId);
    }
    return;
  }

  if (!tracked) {
    return;
  }

  // The optimistic run has no server id yet: the POST response owns arming it,
  // so a summary fetched before dispatch answered must not cancel it.
  if (tracked.runId === '') {
    return;
  }

  if (tracked.runId && activeRun !== null && activeRun.runId !== tracked.runId) {
    return;
  }
  session.finishRun(threadId, activeRun?.runId);
}
