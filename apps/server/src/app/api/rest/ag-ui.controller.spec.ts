import { describe, expect, test } from 'bun:test';
import type { RunLifecycleStore, RunRecord, SessionEvent } from 'harnesys';
import type { AgUiRunAgentInput } from '../../application/ag-ui/ag-ui.types.ts';
import { CancelRunUseCase } from '../../application/threads/cancel-run.use-case.ts';
import { CreateThreadUseCase } from '../../application/threads/create-thread.use-case.ts';
import { RespondRunUseCase } from '../../application/threads/respond-run.use-case.ts';
import { SendThreadRunUseCase } from '../../application/threads/send-thread-run.use-case.ts';
import { StreamRunEventsUseCase } from '../../application/threads/stream-run-events.use-case.ts';
import { nullLogger } from '../../application/workflows/runs/workflow-runtime.fakes.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { AgUiController } from './ag-ui.controller.ts';

const ORG = 'org-1';
const PRINCIPAL: Principal = {
  kind: 'user',
  userId: 'user-1',
  orgId: ORG,
  capabilities: ['desk.read', 'desk.write'],
  isHostAdmin: false,
};

function runRecord(overrides: Partial<RunRecord>): RunRecord {
  const now = '2026-01-01T00:00:00.000Z';
  return {
    runId: 'run-parked',
    threadId: 'thread-existing',
    status: 'needs_input',
    interruptId: 'ask-1',
    attempt: 1,
    leaseEpoch: 2,
    lastSeq: 7,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}
function fakeLifecycle(input: {
  active?: RunRecord | null;
  byId?: RunRecord | null;
}): RunLifecycleStore {
  const store = Object.assign(Object.create(Object.prototype), {
    activeByThread: async () => input.active ?? null,
    get: async () => input.byId ?? input.active ?? null,
  });
  return store as RunLifecycleStore;
}

async function* streamOf(events: SessionEvent[]): AsyncIterable<SessionEvent> {
  for (const event of events) {
    yield event;
  }
}

function parseSseEvents(text: string): Array<Record<string, unknown>> {
  const blocks = text.split('\n\n').map((block) => block.trim());
  return blocks
    .filter((block) => block.startsWith('data: '))
    .map((block) => JSON.parse(block.slice('data: '.length)) as Record<string, unknown>);
}

interface CallLog {
  createThread: Array<Record<string, unknown>>;
  send: Array<Record<string, unknown>>;
  stream: Array<Record<string, unknown>>;
  respond: Array<Record<string, unknown>>;
  reject: Array<Record<string, unknown>>;
  cancel: Array<Record<string, unknown>>;
}

interface Harness {
  controller: AgUiController;
  calls: CallLog;
  cancelDone: Promise<void>;
}

function harness(input: {
  existingThread?: { id: string };
  active?: RunRecord | null;
  accept?: 'queued' | 'stored';
  events?: SessionEvent[];
  pendingEvents?: () => AsyncIterable<SessionEvent>;
}): Harness {
  const calls: CallLog = {
    createThread: [],
    send: [],
    stream: [],
    respond: [],
    reject: [],
    cancel: [],
  };
  let resolveCancel: (() => void) | undefined;
  const cancelDone = new Promise<void>((resolve) => {
    resolveCancel = resolve;
  });
  const createThread: CreateThreadUseCase = Object.assign(
    Object.create(CreateThreadUseCase.prototype),
    {
      execute: async (request: Record<string, unknown>) => {
        calls.createThread.push(request);
        return { id: 'thread-created' };
      },
    },
  );
  const sendThreadRun: SendThreadRunUseCase = Object.assign(
    Object.create(SendThreadRunUseCase.prototype),
    {
      execute: async (request: Record<string, unknown>) => {
        calls.send.push(request);
        const threadId = typeof request.threadId === 'string' ? request.threadId : 'thread-created';
        if (input.accept === 'stored') {
          return {
            status: 'stored',
            reason: 'no_responder',
            threadId,
            threadSeq: 3,
          };
        }
        return { status: 'queued', runId: 'run-1', threadId };
      },
    },
  );
  const streamRunEvents: StreamRunEventsUseCase = Object.assign(
    Object.create(StreamRunEventsUseCase.prototype),
    {
      execute: async (request: Record<string, unknown>) => {
        calls.stream.push(request);
        if (input.pendingEvents !== undefined) {
          return input.pendingEvents();
        }
        return streamOf(input.events ?? []);
      },
    },
  );
  const respondRun: RespondRunUseCase = Object.assign(Object.create(RespondRunUseCase.prototype), {
    execute: async (request: Record<string, unknown>) => {
      calls.respond.push(request);
      return { ok: true };
    },
    reject: async (request: Record<string, unknown>) => {
      calls.reject.push(request);
      return { ok: true };
    },
  });
  const cancelRun: CancelRunUseCase = Object.assign(Object.create(CancelRunUseCase.prototype), {
    execute: async (request: Record<string, unknown>) => {
      calls.cancel.push(request);
      resolveCancel?.();
      return { ok: true };
    },
  });
  const threads: ThreadRepositoryPort = Object.assign(
    Object.create(ThreadRepositoryPort.prototype),
    {
      findById: async () => input.existingThread,
    },
  );
  const active = input.active === undefined ? null : input.active;
  const lifecycle = fakeLifecycle({ active, byId: active });
  const executor: LocalExecutorPort = Object.assign(Object.create(LocalExecutorPort.prototype), {
    lifecycle: async () => lifecycle,
  });
  const controller = new AgUiController(
    createThread,
    sendThreadRun,
    streamRunEvents,
    cancelRun,
    respondRun,
    threads,
    executor,
    nullLogger(),
  );
  return { controller, calls, cancelDone };
}

function requestWith(signal?: AbortSignal): { req: { raw: Request } } {
  const init: RequestInit = { method: 'POST', ...(signal ? { signal } : {}) };
  const raw = new Request('http://localhost/api/orgs/org-1/ag-ui/agents/agent-1', init);
  return { req: { raw } };
}
describe('AgUiController', () => {
  test('creates a thread, sends the last user text, and streams mapped AG-UI events', async () => {
    const h = harness({
      events: [
        { type: 'run.started', attempt: 1 },
        { type: 'text-delta', text: 'Hi' },
        { type: 'run.completed', text: 'Hi' },
      ],
    });
    const input: AgUiRunAgentInput = {
      threadId: 'client-thread',
      runId: 'client-run',
      messages: [
        { role: 'user', content: 'old' },
        { role: 'assistant', content: 'reply' },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'hello ' },
            { type: 'text', text: 'world' },
          ],
        },
      ],
    };
    const response = await h.controller.run(ORG, 'agent-1', PRINCIPAL, input, requestWith());
    const events = parseSseEvents(await response.text());
    expect(h.calls.createThread).toHaveLength(1);
    expect(h.calls.createThread[0]).toMatchObject({
      orgId: ORG,
      principal: PRINCIPAL,
      body: { kind: 'chat', agentId: 'agent-1' },
    });
    expect(h.calls.send[0]).toMatchObject({
      orgId: ORG,
      threadId: 'thread-created',
      body: { text: 'hello world', agentId: 'agent-1' },
      attribution: { startedByUserId: 'user-1', via: 'direct' },
    });
    expect(events.map((event) => event.type)).toEqual([
      'RUN_STARTED',
      'TEXT_MESSAGE_START',
      'TEXT_MESSAGE_CONTENT',
      'TEXT_MESSAGE_END',
      'RUN_FINISHED',
    ]);
    expect(events[0]).toMatchObject({
      threadId: 'thread-created',
      runId: 'client-run',
      protocolVersion: '1.0',
    });
    expect(events[2]).toMatchObject({ delta: 'Hi' });
  });
  test('resumes a parked run through RespondRunUseCase and streams from the parked seq', async () => {
    const parked = runRecord({});
    const h = harness({
      existingThread: { id: 'thread-existing' },
      active: parked,
      events: [
        { type: 'run.started', attempt: 2 },
        { type: 'text-delta', text: 'Resumed' },
        { type: 'run.completed' },
      ],
    });
    const input: AgUiRunAgentInput = {
      threadId: 'thread-existing',
      runId: 'client-run-2',
      messages: [],
      resume: [{ interruptId: 'ask-1', status: 'resolved', payload: { approved: true } }],
    };
    const response = await h.controller.run(ORG, 'agent-1', PRINCIPAL, input, requestWith());
    const events = parseSseEvents(await response.text());
    expect(h.calls.createThread).toEqual([]);
    expect(h.calls.respond).toHaveLength(1);
    expect(h.calls.respond[0]).toMatchObject({
      orgId: ORG,
      threadId: 'thread-existing',
      runId: 'run-parked',
      body: { askId: 'ask-1', payload: { approved: true } },
      surface: 'web',
      principal: PRINCIPAL,
    });
    expect(h.calls.stream[0]).toMatchObject({
      orgId: ORG,
      threadId: 'thread-existing',
      runId: 'run-parked',
      fromSeq: 7,
    });
    expect(events[0]).toMatchObject({
      type: 'RUN_STARTED',
      threadId: 'thread-existing',
      runId: 'client-run-2',
    });
    expect(events.some((event) => event.type === 'TEXT_MESSAGE_CONTENT')).toBe(true);
    expect(events.at(-1)).toMatchObject({ type: 'RUN_FINISHED' });
  });
  test('accepts legacy forwardedProps resume and rejects cancelled interrupts', async () => {
    const h = harness({
      existingThread: { id: 'thread-existing' },
      active: runRecord({ runId: 'run-legacy' }),
      events: [{ type: 'run.completed' }],
    });
    await h.controller.run(
      ORG,
      'agent-1',
      PRINCIPAL,
      {
        threadId: 'thread-existing',
        messages: [],
        forwardedProps: { command: { resume: { approved: false } } },
      },
      requestWith(),
    );
    expect(h.calls.respond[0]).toMatchObject({
      runId: 'run-legacy',
      body: { askId: 'ask-1', payload: { approved: false } },
    });
    const cancelled = harness({
      existingThread: { id: 'thread-existing' },
      active: runRecord({ runId: 'run-cancel' }),
      events: [{ type: 'run.completed' }],
    });
    await cancelled.controller.run(
      ORG,
      'agent-1',
      PRINCIPAL,
      {
        threadId: 'thread-existing',
        messages: [],
        resume: [{ interruptId: 'ask-1', status: 'cancelled' }],
      },
      requestWith(),
    );
    expect(cancelled.calls.reject[0]).toMatchObject({
      runId: 'run-cancel',
      body: { askId: 'ask-1' },
    });
  });
  test('cancels the Harnesys run when the client aborts the SSE request', async () => {
    const h = harness({
      existingThread: { id: 'thread-existing' },
      active: runRecord({ status: 'running', interruptId: undefined }),
      pendingEvents: () =>
        (async function* () {
          yield { type: 'run.started', attempt: 1 } satisfies SessionEvent;
          await new Promise<void>(() => {});
        })(),
    });
    const abort = new AbortController();
    const response = await h.controller.run(
      ORG,
      'agent-1',
      PRINCIPAL,
      { threadId: 'thread-existing', messages: [{ role: 'user', content: 'work' }] },
      requestWith(abort.signal),
    );
    const body = response.text();
    abort.abort();
    await h.cancelDone;
    const text = await body;
    expect(parseSseEvents(text).map((event) => event.type)).toEqual(['RUN_STARTED']);
    expect(h.calls.cancel[0]).toMatchObject({
      orgId: ORG,
      threadId: 'thread-existing',
      runId: 'run-1',
      reason: 'ag-ui client disconnected',
      principal: PRINCIPAL,
    });
  });
});
