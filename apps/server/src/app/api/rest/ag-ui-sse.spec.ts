import { describe, expect, test } from 'bun:test';
import type { RunLifecycleStore, RunRecord, SessionEvent } from 'harnesys';
import { nullLogger } from '../../application/workflows/runs/workflow-runtime.fakes.ts';
import { streamAgUiSse } from './ag-ui-sse.ts';

function runRecord(overrides: Partial<RunRecord> = {}): RunRecord {
  const now = '2026-01-01T00:00:00.000Z';
  return {
    runId: 'harness-run-1',
    threadId: 'thread-1',
    status: 'running',
    attempt: 1,
    leaseEpoch: 1,
    lastSeq: 1,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function lifecycleOf(rec: RunRecord | null): RunLifecycleStore {
  const store = Object.assign(Object.create(Object.prototype), {
    get: async () => rec,
    activeByThread: async () => rec,
  });
  return store as RunLifecycleStore;
}

function parseSseEvents(text: string): Array<Record<string, unknown>> {
  return text
    .split('\n\n')
    .map((block) => block.trim())
    .filter((block) => block.startsWith('data: '))
    .map((block) => JSON.parse(block.slice('data: '.length)) as Record<string, unknown>);
}

async function* eventsOf(values: SessionEvent[]): AsyncIterable<SessionEvent> {
  for (const value of values) {
    yield value;
  }
}

function streamOf(
  events: AsyncIterable<SessionEvent>,
  options: {
    rec?: RunRecord | null;
    signal?: AbortSignal;
    onClientAbort?: () => Promise<void>;
  } = {},
) {
  return streamAgUiSse({
    threadId: 'thread-1',
    runId: 'agui-run-1',
    harnessRunId: 'harness-run-1',
    events,
    lifecycle: lifecycleOf(options.rec === undefined ? runRecord() : options.rec),
    log: nullLogger(),
    ...(options.signal === undefined ? {} : { signal: options.signal }),
    ...(options.onClientAbort === undefined ? {} : { onClientAbort: options.onClientAbort }),
  });
}

describe('AG-UI SSE stream', () => {
  test('maps run.notice and run.cancelled with a single terminal frame', async () => {
    const response = streamOf(
      eventsOf([
        { type: 'run.started', attempt: 1 },
        { type: 'run.notice', code: 'n1', message: 'heads up' },
        { type: 'run.cancelled', reason: 'stop' },
        { type: 'done', text: 'late' },
      ]),
    );
    const frames = parseSseEvents(await response.text());
    expect(frames).toEqual([
      { type: 'RUN_STARTED', threadId: 'thread-1', runId: 'agui-run-1', protocolVersion: '1.0' },
      {
        type: 'CUSTOM',
        name: 'harness.run.notice',
        value: { code: 'n1', message: 'heads up' },
      },
      {
        type: 'RUN_FINISHED',
        threadId: 'thread-1',
        runId: 'agui-run-1',
        outcome: { type: 'cancelled' },
      },
    ]);
  });

  test('emits RUN_ERROR and closes when the event stream throws', async () => {
    const failing = (async function* (): AsyncIterable<SessionEvent> {
      yield { type: 'run.started', attempt: 1 };
      throw new Error('boom');
    })();
    const response = streamOf(failing);
    const frames = parseSseEvents(await response.text());
    expect(frames.map((frame) => frame.type)).toEqual(['RUN_STARTED', 'RUN_ERROR']);
    expect(frames[1]).toMatchObject({ type: 'RUN_ERROR', message: 'boom' });
  });

  test('emits terminal frame from lifecycle state when the stream ends without one', async () => {
    const failed = streamOf(eventsOf([{ type: 'run.started', attempt: 1 }]), {
      rec: runRecord({ status: 'failed' }),
    });
    expect(parseSseEvents(await failed.text()).at(-1)).toMatchObject({
      type: 'RUN_ERROR',
      message: 'run failed',
    });

    const interrupted = streamOf(eventsOf([{ type: 'run.started', attempt: 1 }]), {
      rec: runRecord({ status: 'needs_input', interruptId: 'ask-9' }),
    });
    expect(parseSseEvents(await interrupted.text()).at(-1)).toMatchObject({
      type: 'RUN_FINISHED',
      outcome: {
        type: 'interrupt',
        interrupts: [{ id: 'ask-9', reason: 'needs_input' }],
      },
    });
  });

  test('maps ask events to an interrupt terminal frame and avoids duplicate terminals', async () => {
    const response = streamOf(
      eventsOf([
        { type: 'run.started', attempt: 1 },
        {
          type: 'ask',
          askId: 'ask-1',
          source: 'permission',
          prompt: 'Allow?',
          schema: { type: 'object' },
        },
        { type: 'run.completed' },
      ]),
    );
    const frames = parseSseEvents(await response.text());
    expect(frames).toHaveLength(2);
    expect(frames[1]).toMatchObject({
      type: 'RUN_FINISHED',
      outcome: {
        type: 'interrupt',
        interrupts: [{ id: 'ask-1', reason: 'permission', message: 'Allow?' }],
      },
    });
  });

  test('cancels an aborted run once and still closes the response stream', async () => {
    let cancels = 0;
    let resolveCancel: (() => void) | undefined;
    const cancelDone = new Promise<void>((resolve) => {
      resolveCancel = resolve;
    });
    const pending = (async function* (): AsyncIterable<SessionEvent> {
      yield { type: 'run.started', attempt: 1 };
      await new Promise<void>(() => {});
    })();
    const abort = new AbortController();
    const response = streamOf(pending, {
      signal: abort.signal,
      onClientAbort: async () => {
        cancels += 1;
        resolveCancel?.();
      },
    });
    const body = response.text();
    abort.abort();
    abort.abort();
    await cancelDone;
    const frames = parseSseEvents(await body);
    expect(cancels).toBe(1);
    expect(frames.map((frame) => frame.type)).toEqual(['RUN_STARTED']);
  });
});
