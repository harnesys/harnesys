import { describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import type { RunLifecycleStatus, RunLifecycleStore, SessionEvent } from 'harnesys';
import { streamRunSse } from './thread-run-sse.ts';

class NullLogger extends Logger {
  child(): Logger {
    return this;
  }
  info(): void {}
  debug(): void {}
  warn(): void {}
  error(): void {}
}

function makeLifecycle(status: RunLifecycleStatus): RunLifecycleStore {
  return {
    get: async (runId: string) => ({
      runId,
      threadId: 'thread-1',
      status,
      attempt: 1,
      leaseEpoch: 1,
      lastSeq: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }),
  } as never;
}

function makeControllableEvents(): {
  iterable: AsyncIterable<SessionEvent>;
  push: (ev: SessionEvent) => void;
  finish: () => void;
  returnCalls: () => number;
} {
  const queue: SessionEvent[] = [];
  let wake: (() => void) | null = null;
  let done = false;
  let returns = 0;
  const iterator: AsyncIterator<SessionEvent> = {
    next: async () => {
      for (;;) {
        const item = queue.shift();
        if (item !== undefined) {
          return { value: item, done: false };
        }
        if (done) {
          return { value: undefined, done: true };
        }
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
      }
    },
    return: async () => {
      returns += 1;
      done = true;
      wake?.();
      wake = null;
      return { value: undefined, done: true };
    },
  };
  return {
    iterable: {
      [Symbol.asyncIterator]() {
        return iterator;
      },
    },
    push: (ev) => {
      queue.push(ev);
      wake?.();
      wake = null;
    },
    finish: () => {
      done = true;
      wake?.();
      wake = null;
    },
    returnCalls: () => returns,
  };
}

describe('streamRunSse', () => {
  test('calls iterator.return() when the request signal aborts', async () => {
    const ctrl = makeControllableEvents();
    const abort = new AbortController();
    const response = streamRunSse(
      'run-1',
      ctrl.iterable,
      makeLifecycle('running'),
      new NullLogger(),
      abort.signal,
    );
    const reader = response.body?.getReader();
    expect(reader).toBeDefined();

    ctrl.push({ type: 'text-delta', text: 'hello', seq: 1, runId: 'run-1' } as SessionEvent);
    const firstChunk = await reader?.read();
    expect(firstChunk?.done).toBe(false);
    expect(new TextDecoder().decode(firstChunk?.value)).toContain('event: text-delta');

    abort.abort();
    await Bun.sleep(10);
    expect(ctrl.returnCalls()).toBe(1);
    const afterAbort = await reader?.read();
    expect(afterAbort?.done).toBe(true);
  });

  test('calls iterator.return() when the response stream is cancelled', async () => {
    const ctrl = makeControllableEvents();
    const abort = new AbortController();
    const response = streamRunSse(
      'run-2',
      ctrl.iterable,
      makeLifecycle('running'),
      new NullLogger(),
      abort.signal,
    );
    const reader = response.body?.getReader();
    expect(reader).toBeDefined();

    await reader?.cancel('client disconnected');
    await Bun.sleep(10);
    expect(ctrl.returnCalls()).toBe(1);
  });

  test('calls iterator.return() immediately if signal is already aborted', async () => {
    const ctrl = makeControllableEvents();
    const abort = new AbortController();
    abort.abort();
    const response = streamRunSse(
      'run-3',
      ctrl.iterable,
      makeLifecycle('running'),
      new NullLogger(),
      abort.signal,
    );
    const text = await response.text();
    expect(text).toBe('');
    expect(ctrl.returnCalls()).toBe(1);
  });

  test('streams events and run-paused frame preserving SSE wire format', async () => {
    const ctrl = makeControllableEvents();
    const response = streamRunSse(
      'run-4',
      ctrl.iterable,
      makeLifecycle('completed'),
      new NullLogger(),
      new AbortController().signal,
    );
    const doneEv = { type: 'run.completed', seq: 5, runId: 'run-4' } as SessionEvent;
    ctrl.push(doneEv);
    const text = await response.text();
    expect(text).toContain(`id: 5\nevent: run.completed\ndata: ${JSON.stringify(doneEv)}\n\n`);
    expect(text).toContain(
      `event: run-paused\ndata: ${JSON.stringify({ runId: 'run-4', status: 'completed' })}\n\n`,
    );
    expect(ctrl.returnCalls()).toBe(1);
  });
});
