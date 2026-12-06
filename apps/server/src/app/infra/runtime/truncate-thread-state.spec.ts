import { expect, test } from 'bun:test';
import type { PendingSessionEvent, SessionEvent, SessionHandle } from 'harnesys';
import { InMemoryRunEventStore, InMemoryRunLifecycleStore } from 'harnesys';
import {
  cancelActiveForTruncate,
  type ThreadHistoryDeps,
  undoThreadCompaction,
} from './truncate-thread-state.ts';

class RecordingSession implements SessionHandle {
  constructor(private readonly cancelled: string[]) {}

  send(): Promise<{ runId: string }> {
    return Promise.resolve({ runId: 'run-1' });
  }

  async respond(): Promise<void> {}

  async reject(): Promise<void> {}

  async cancel(runId: string): Promise<void> {
    this.cancelled.push(runId);
  }

  subscribe(): AsyncIterable<SessionEvent> {
    return (async function* () {})();
  }

  runOf(): Promise<null> {
    return Promise.resolve(null);
  }

  activeRun(): Promise<null> {
    return Promise.resolve(null);
  }
}

function depsWith(events: InMemoryRunEventStore): ThreadHistoryDeps {
  return {
    events,
    sessions: new Map(),
    lifecycle: new InMemoryRunLifecycleStore(events),
    sessionFor: (): Promise<SessionHandle> => Promise.reject(new Error('not used')),
    abortRun: () => {},
  };
}

test('truncating aborts the engine run before cancelling it', async () => {
  const events = new InMemoryRunEventStore();
  const lifecycle = new InMemoryRunLifecycleStore(events);
  await lifecycle.create({
    runId: 'run-1',
    threadId: 'thread-1',
    agentId: 'agent-1',
    agentName: 'Agent',
  });
  const aborted: string[] = [];
  const cancelled: string[] = [];
  await cancelActiveForTruncate(
    {
      ...depsWith(events),
      lifecycle,
      abortRun: (runId) => aborted.push(runId),
      sessionFor: async () => new RecordingSession(cancelled),
    },
    'thread-1',
  );
  expect(aborted).toEqual(['run-1']);
  expect(cancelled).toEqual(['run-1']);
});

test('undo removes the compaction progress marker, its deltas and the anchor together', async () => {
  const events = new InMemoryRunEventStore();
  const threadId = 'thread-1';
  await events.appendForThread(threadId, 'run-1', [
    { type: 'user', text: 'hello' } as PendingSessionEvent,
    {
      type: 'compaction.progress',
      id: 'c1',
      phase: 'started',
      reason: 'manual',
      coveredFrom: 0,
      coveredUntil: 1,
    } as PendingSessionEvent,
    { type: 'text-delta', text: 'summary', id: 'd1' } as PendingSessionEvent,
    {
      type: 'compaction',
      id: 'c1',
      reason: 'manual',
      coveredFrom: 0,
      coveredUntil: 1,
      tokensBefore: 100,
      tokensAfter: 20,
    } as PendingSessionEvent,
    { type: 'user', text: 'after' } as PendingSessionEvent,
  ]);

  const removed = await undoThreadCompaction(depsWith(events), threadId);

  expect(removed.type).toBe('compaction');
  const remaining = await events.listByThread(threadId);
  expect(remaining.map((event) => event.type)).toEqual(['user', 'user']);
});

test('undo without a progress marker removes only the anchor', async () => {
  const events = new InMemoryRunEventStore();
  const threadId = 'thread-1';
  await events.appendForThread(threadId, 'run-1', [
    { type: 'user', text: 'hello' } as PendingSessionEvent,
    {
      type: 'compaction',
      id: 'c1',
      reason: 'manual',
      coveredFrom: 0,
      coveredUntil: 1,
      tokensBefore: 100,
      tokensAfter: 20,
    } as PendingSessionEvent,
  ]);

  const removed = await undoThreadCompaction(depsWith(events), threadId);

  expect(removed.type).toBe('compaction');
  const remaining = await events.listByThread(threadId);
  expect(remaining.map((event) => event.type)).toEqual(['user']);
});
