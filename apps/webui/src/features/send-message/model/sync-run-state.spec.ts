import { describe, expect, test } from 'bun:test';
import type { RunLifecycleStatus } from '@harnesys/contracts';
import type { SessionEvent, ThreadActiveRun } from '@harnesys/studio-shared';
import { useSessionStore } from '@/entities/session';
import { syncRunStateFromThread } from './sync-run-state';

const THREAD = 'thread-run-state-race';
const RUN = '00000000-0000-4000-8000-000000000001';

function activeRun(status: RunLifecycleStatus): ThreadActiveRun {
  return { runId: RUN, status };
}

function reset(): void {
  useSessionStore.getState().dropThreadLog(THREAD);
  useSessionStore.setState({
    events: {},
    activeRuns: {},
    seqCeil: {},
    history: {},
    sentSkills: {},
  });
}

describe('syncRunStateFromThread', () => {
  test('does not re-arm a run whose terminal event is still in the pending frame buffer', () => {
    reset();
    const session = useSessionStore.getState();
    session.startRun(THREAD, new AbortController(), RUN);
    session.appendEvent(THREAD, {
      type: 'run.completed',
      runId: RUN,
      seq: 2,
      threadSeq: 2,
    } as SessionEvent);
    session.finishRun(THREAD, RUN);

    expect(useSessionStore.getState().hasTerminalEvent(THREAD, RUN)).toBe(true);
    syncRunStateFromThread(THREAD, activeRun('running'));

    expect(useSessionStore.getState().activeRuns[THREAD]).toBeUndefined();
    reset();
  });

  test('still arms a live run from a summary without a local terminal event', () => {
    reset();
    syncRunStateFromThread(THREAD, activeRun('running'));

    expect(useSessionStore.getState().activeRuns[THREAD]?.runId).toBe(RUN);
    reset();
  });
});
