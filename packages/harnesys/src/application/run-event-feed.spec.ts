import { describe, expect, test } from 'bun:test';
import type { RunEventBus } from '../adapters/run-event-bus.ts';
import { createRunEventBus } from '../adapters/run-event-bus.ts';
import type { RunLifecycleStatus, RunRecord } from '../ports/run-lifecycle-store.ts';
import type { SessionEvent } from '../ports/session.ts';
import { createRunEventFeed, type RunEventFeedDeps } from './run-event-feed.ts';

const IDLE_MS = 10;
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function retryEvent(attempt: number): SessionEvent {
  return {
    type: 'model.retry',
    attempt,
    maxRetries: 3,
    delayMs: 30_000,
    message: `Retrying ${attempt}/3`,
    seq: 10 + attempt,
    runId: 'r1',
  };
}

function record(status: RunLifecycleStatus): RunRecord {
  return {
    runId: 'r1',
    threadId: 't1',
    status,
    attempt: 1,
    leaseEpoch: 1,
    lastSeq: 12,
    createdAt: '2026-10-05T00:00:00.000Z',
    updatedAt: '2026-10-05T00:00:00.000Z',
  };
}

function makeDeps(
  status: () => RunLifecycleStatus | null,
  tail: SessionEvent[] = [],
): Omit<RunEventFeedDeps, 'bus'> {
  return {
    events: { tail: async () => tail },
    lifecycle: {
      get: async () => {
        const current = status();
        return current === null ? null : record(current);
      },
    },
    idleMs: IDLE_MS,
  };
}

function makeFeed(
  bus: RunEventBus,
  status: () => RunLifecycleStatus | null,
): ReturnType<typeof createRunEventFeed> {
  return createRunEventFeed({ ...makeDeps(status), bus });
}

describe('run event feed subscribe', () => {
  test('delivers events published after an idle backstop timeout', async () => {
    const bus = createRunEventBus();
    let closed = false;
    const feed = makeFeed(bus, () => (closed ? 'failed' : 'running'));
    const it = feed.subscribe('r1', 0)[Symbol.asyncIterator]();
    const first = it.next();
    await sleep(IDLE_MS * 3);
    const ev1 = retryEvent(1);
    const ev2 = retryEvent(2);
    bus.publish('t1', 'r1', [ev1]);
    bus.publish('t1', 'r1', [ev2]);
    expect((await first).value).toEqual(ev1);
    expect((await it.next()).value).toEqual(ev2);
    closed = true;
    expect((await it.next()).done).toBe(true);
  });
  test('stays open on needs_input so a later answer is delivered', async () => {
    const bus = createRunEventBus();
    const feed = makeFeed(bus, () => 'needs_input');
    const it = feed.subscribe('r1', 0)[Symbol.asyncIterator]();
    const pending = it.next();
    await sleep(IDLE_MS * 2);
    const ask = {
      type: 'ask',
      askId: 'a1',
      schema: {},
      source: 'ask_user',
      seq: 3,
      runId: 'r1',
    } as SessionEvent;
    bus.publish('t1', 'r1', [ask]);
    expect((await pending).value).toEqual(ask);
    const answer = {
      type: 'hitl.answer',
      interruptId: 'a1',
      payload: { choice: 'ok' },
      seq: 4,
      runId: 'r1',
    } as SessionEvent;
    bus.publish('t1', 'r1', [answer]);
    expect((await it.next()).value).toEqual(answer);
    await it.return?.(undefined);
  });
  test('skips events already covered by the journal tail', async () => {
    const bus = createRunEventBus();
    const ev1 = retryEvent(1);
    const feed = createRunEventFeed({ ...makeDeps(() => null, [ev1]), bus });
    const it = feed.subscribe('r1', 0)[Symbol.asyncIterator]();
    expect((await it.next()).value).toEqual(ev1);
    bus.publish('t1', 'r1', [ev1]);
    const ev2 = retryEvent(2);
    bus.publish('t1', 'r1', [ev2]);
    expect((await it.next()).value).toEqual(ev2);
  });
  test('delivers seq-less live events between replayed and newer sequenced events', async () => {
    const bus = createRunEventBus();
    const replayed = { ...retryEvent(1), seq: 3 } as SessionEvent;
    const feed = createRunEventFeed({ ...makeDeps(() => null, [replayed]), bus });
    const it = feed.subscribe('r1', 0)[Symbol.asyncIterator]();
    expect((await it.next()).value).toEqual(replayed);
    const live = { type: 'text-delta', text: 'partial', runId: 'r1' } as SessionEvent;
    bus.publish('t1', 'r1', [live]);
    expect((await it.next()).value).toEqual(live);
    const next = { ...retryEvent(1), attempt: 4, seq: 4 } as SessionEvent;
    bus.publish('t1', 'r1', [next]);
    expect((await it.next()).value).toEqual(next);
    bus.publish('t1', 'r1', [replayed]);
    bus.publish('t1', 'r1', [live]);
    expect((await it.next()).value).toBe(live);
    await it.return?.(undefined);
  });
  test('forwards threadId and runId to the publish listener', () => {
    const seen: Array<{ threadId: string; runId: string; count: number }> = [];
    const bus = createRunEventBus({
      onPublish: (threadId, runId, events) => {
        seen.push({ threadId, runId, count: events.length });
      },
    });
    bus.publish('t1', 'r1', [retryEvent(1)]);
    expect(seen).toEqual([{ threadId: 't1', runId: 'r1', count: 1 }]);
  });
  test('exits cleanly on idle backstop when the run has been deleted', async () => {
    const bus = createRunEventBus();
    let deleted = false;
    const feed = makeFeed(bus, () => (deleted ? null : 'running'));
    const it = feed.subscribe('r1', 0)[Symbol.asyncIterator]();
    const pending = it.next();
    await sleep(IDLE_MS * 2);
    deleted = true;
    expect((await pending).done).toBe(true);
  });
  test('clears idle backstop timers when events arrive before timeout', async () => {
    const bus = createRunEventBus();
    const feed = createRunEventFeed({
      ...makeDeps(() => 'running'),
      bus,
      idleMs: 60_000,
    });
    const activeTimers = new Set<ReturnType<typeof setTimeout>>();
    const origSetTimeout = globalThis.setTimeout;
    const origClearTimeout = globalThis.clearTimeout;
    globalThis.setTimeout = ((...args: Parameters<typeof setTimeout>) => {
      const handle = origSetTimeout(...args);
      activeTimers.add(handle);
      return handle;
    }) as typeof setTimeout;
    globalThis.clearTimeout = ((handle?: ReturnType<typeof setTimeout>) => {
      if (handle !== undefined) {
        activeTimers.delete(handle);
      }
      return origClearTimeout(handle);
    }) as typeof clearTimeout;

    try {
      const it = feed.subscribe('r1', 0)[Symbol.asyncIterator]();
      for (let i = 1; i <= 10; i += 1) {
        const next = it.next();
        bus.publish('t1', 'r1', [retryEvent(i)]);
        expect((await next).value.seq).toBe(10 + i);
      }
      expect(activeTimers.size).toBe(0);
      await it.return?.(undefined);
    } finally {
      globalThis.setTimeout = origSetTimeout;
      globalThis.clearTimeout = origClearTimeout;
    }
  });
});
