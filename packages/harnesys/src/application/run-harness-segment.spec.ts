import { describe, expect, test } from 'bun:test';
import { InMemoryRunEventStore } from '../adapters/in-memory-run-event-store.ts';
import { InMemoryRunLifecycleStore } from '../adapters/in-memory-run-lifecycle-store.ts';
import { InMemoryRuntimeState } from '../adapters/in-memory-runtime-state.ts';
import type { AgentDefinition } from '../domain/agent-definition.ts';
import type {
  HarnessRunHandle,
  HarnessRunInput,
  HarnessRuntimePort,
  HarnessStreamEvent,
} from '../ports/harness.ts';
import { NOOP_LOGGER } from '../ports/logger.ts';
import type { ModelsPort } from '../ports/models.ts';
import type { SessionEvent } from '../ports/session.ts';
import { createRunEngine } from './run-engine.ts';

const MODELS: ModelsPort = {
  get: async () => {
    throw new Error('model lookup is not used by harness runs');
  },
};

const HARNESS_AGENT: AgentDefinition = {
  id: 'agent-1',
  name: 'Coder',
  engine: {
    kind: 'harness',
    driver: 'opencode',
    model: 'provider/model',
    effort: 'high',
    mode: 'plan',
    options: { approvalPolicy: 'never' },
  },
  prompts: { main: { instructions: 'You are a coder.' } },
  graph: {
    nodes: { start: { type: 'core:start' }, end: { type: 'core:end' } },
    edges: [{ from: 'start', to: 'end' }],
  },
  budget: { maxSteps: 10 },
};

function handleOf(events: HarnessStreamEvent[]): HarnessRunHandle {
  return {
    events: (async function* () {
      for (const event of events) {
        yield event;
      }
    })(),
    cancel: async () => undefined,
  };
}

function setup(
  port: HarnessRuntimePort | undefined,
  live?: (threadId: string, runId: string, events: SessionEvent[]) => void,
) {
  const events = new InMemoryRunEventStore();
  const lifecycle = new InMemoryRunLifecycleStore(events);
  const engine = createRunEngine({
    lifecycle,
    events,
    instanceId: 'node-1',
    models: MODELS,
    toolRegistry: new Map(),
    toolMessages: 'ordered',
    agents: { resolve: () => HARNESS_AGENT },
    ...(port === undefined ? {} : { harness: port }),
    ...(live === undefined ? {} : { live }),
    logger: NOOP_LOGGER,
  });
  return { events, lifecycle, engine };
}

async function createClaimedRun(
  lifecycle: InMemoryRunLifecycleStore,
  runId: string,
  input = 'do work',
) {
  await lifecycle.create(
    {
      runId,
      threadId: 'thread-1',
      agentId: HARNESS_AGENT.id,
      agentName: 'Coder',
    },
    [{ type: 'user', text: input }],
  );
  return lifecycle.claim(runId, 'node-1', 60_000);
}

describe('run engine harness branch', () => {
  test('persists text, tool, usage and completes the run', async () => {
    const calls: HarnessRunInput[] = [];
    const port: HarnessRuntimePort = {
      run: async (input) => {
        calls.push(input);
        return handleOf([
          { type: 'text-delta', text: 'Hel' },
          { type: 'reasoning-delta', text: 'think' },
          {
            type: 'tool',
            phase: 'requested',
            toolCallId: 't1',
            name: 'read',
            input: { path: 'a' },
          },
          { type: 'tool', phase: 'completed', toolCallId: 't1', name: 'read', output: 'ok' },
          {
            type: 'model.usage',
            usage: { model: 'provider/model', promptTokens: 10, generatedTokens: 4 },
          },
          { type: 'text-delta', text: 'lo' },
          { type: 'run.completed', text: 'Hello' },
        ]);
      },
    };
    const { events, lifecycle, engine } = setup(port);
    await createClaimedRun(lifecycle, 'run-1');
    await engine.execute('run-1', {
      state: new InMemoryRuntimeState('thread-1'),
      agent: HARNESS_AGENT,
      scope: { orgId: 'org-1', agentId: HARNESS_AGENT.id, sourceIds: [], threadId: 'thread-1' },
      paths: { cwd: '/tmp', allow: ['/tmp'] },
    });
    const record = await lifecycle.get('run-1');
    expect(record?.status).toBe('completed');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      orgId: 'org-1',
      threadId: 'thread-1',
      driver: 'opencode',
      model: 'provider/model',
      effort: 'high',
      mode: 'plan',
      options: { approvalPolicy: 'never' },
      input: { text: 'do work' },
      resume: null,
      cwd: '/tmp',
      persistSession: true,
    });
    const persisted = await events.listByRun('run-1');
    const types = persisted.map((event) => event.type);
    expect(types).toContain('tool');
    expect(types).toContain('model.usage');
    expect(types).toContain('run.completed');
    const completed = persisted.find((event) => event.type === 'run.completed');
    expect(completed && 'text' in completed ? completed.text : null).toBe('Hello');
  });

  test('parks on ask and resumes with the answer', async () => {
    const calls: HarnessRunInput[] = [];
    const port: HarnessRuntimePort = {
      run: async (input) => {
        calls.push(input);
        if (calls.length === 1) {
          return handleOf([
            { type: 'text-delta', text: 'need permission' },
            {
              type: 'ask',
              askId: 'ask-1',
              schema: { type: 'object' },
              source: 'permission',
              prompt: 'run shell?',
            },
          ]);
        }
        return handleOf([{ type: 'text-delta', text: 'done' }, { type: 'run.completed' }]);
      },
    };
    const { events, lifecycle, engine } = setup(port);
    await createClaimedRun(lifecycle, 'run-2');
    const opts = {
      state: new InMemoryRuntimeState('thread-1'),
      agent: HARNESS_AGENT,
      scope: { orgId: 'org-1', agentId: HARNESS_AGENT.id, sourceIds: [], threadId: 'thread-1' },
      paths: { cwd: '/tmp', allow: ['/tmp'] },
    };
    await engine.execute('run-2', opts);
    const parked = await lifecycle.get('run-2');
    expect(parked?.status).toBe('needs_input');
    expect(parked?.interruptId).toBe('ask-1');
    const parkedEvents = await events.listByRun('run-2');
    const parkedUsage = parkedEvents.find((event) => event.type === 'model.usage');
    expect(parkedUsage?.type === 'model.usage' ? parkedUsage.text : null).toBe('need permission');
    if (parked === null) {
      throw new Error('run-2 was not persisted');
    }

    await lifecycle.transition('run-2', parked.leaseEpoch, {
      from: 'needs_input',
      to: 'queued',
      interruptId: null,
      events: [
        {
          type: 'hitl.answer',
          interruptId: 'ask-1',
          payload: { approved: true },
        },
      ],
    });
    await lifecycle.claim('run-2', 'node-1', 60_000);
    await engine.execute('run-2', opts);
    const finished = await lifecycle.get('run-2');
    expect(finished?.status).toBe('completed');
    expect(calls).toHaveLength(2);
    expect(calls[1]?.input).toBeNull();
    expect(calls[1]?.resume).toEqual({
      askId: 'ask-1',
      payload: { approved: true },
    });
  });

  test('normalizes and flushes harness streaming events into live and journal', async () => {
    const liveBatches: SessionEvent[][] = [];
    const port: HarnessRuntimePort = {
      run: async () =>
        handleOf([
          { type: 'text-delta', text: 'Hel' },
          { type: 'reasoning-delta', text: 'think' },
          { type: 'tool', phase: 'streaming', toolCallId: 't1', name: 'read', delta: '' },
          {
            type: 'tool',
            phase: 'requested',
            toolCallId: 't1',
            name: 'read',
            input: { path: 'a' },
          },
          { type: 'tool', phase: 'completed', toolCallId: 't1', name: 'read', output: 'ok' },
          { type: 'tool', phase: 'failed', toolCallId: 't2', name: 'write', message: 'denied' },
          {
            type: 'model.usage',
            usage: { model: 'provider/model', promptTokens: 10, generatedTokens: 4 },
          },
          { type: 'model.retry', attempt: 1, maxRetries: 3, delayMs: 50, message: 'retry' },
          { type: 'run.notice', code: 'session_reset', message: 'notice' },
          { type: 'run.completed', text: 'Hello' },
        ]),
    };
    const { events, lifecycle, engine } = setup(port, (_threadId, _runId, batch) => {
      liveBatches.push(batch);
    });
    await createClaimedRun(lifecycle, 'run-stream');
    await engine.execute('run-stream', {
      state: new InMemoryRuntimeState('thread-1'),
      agent: HARNESS_AGENT,
      scope: { orgId: 'org-1', agentId: HARNESS_AGENT.id, sourceIds: [], threadId: 'thread-1' },
      paths: { cwd: '/tmp', allow: ['/tmp'] },
    });
    const journal = await events.listByRun('run-stream');
    expect(journal.map((event) => event.type)).toEqual(
      expect.arrayContaining([
        'run.started',
        'tool',
        'model.usage',
        'model.retry',
        'run.notice',
        'run.completed',
      ]),
    );
    expect(journal.filter((event) => event.type === 'tool').map((event) => event.phase)).toEqual([
      'streaming',
      'requested',
      'completed',
      'failed',
    ]);
    const live = liveBatches.flat();
    expect(live.filter((event) => event.type === 'text-delta').map((event) => event.text)).toEqual([
      'Hel',
    ]);
    expect(
      live.filter((event) => event.type === 'reasoning-delta').map((event) => event.text),
    ).toEqual(['think']);
    const thread = await events.listByThread('thread-1');
    expect(thread.some((event) => event.type === 'run.completed')).toBe(true);
    expect(thread.some((event) => event.type === 'model.usage')).toBe(true);
    const usage = thread.find((event) => event.type === 'model.usage');
    expect(usage?.type === 'model.usage' ? usage.text : null).toBe('Hel');
    expect(usage?.type === 'model.usage' ? usage.reasoning : null).toBe('think');
    expect(thread.some((event) => event.type === 'run.notice')).toBe(true);
    expect(thread.some((event) => event.type === 'tool' && event.phase === 'failed')).toBe(true);
    expect((await lifecycle.get('run-stream'))?.status).toBe('completed');
  });

  test('parks on multiple sequential asks and resumes with approve and reject', async () => {
    const calls: HarnessRunInput[] = [];
    const port: HarnessRuntimePort = {
      run: async (input) => {
        calls.push(input);
        if (calls.length === 1) {
          return handleOf([
            {
              type: 'ask',
              askId: 'ask-1',
              schema: { type: 'object' },
              source: 'permission',
              prompt: 'first?',
            },
          ]);
        }
        if (calls.length === 2) {
          return handleOf([
            {
              type: 'ask',
              askId: 'ask-2',
              schema: { type: 'object' },
              source: 'permission',
              prompt: 'second?',
            },
          ]);
        }
        return handleOf([{ type: 'text-delta', text: 'done' }, { type: 'run.completed' }]);
      },
    };
    const { events, lifecycle, engine } = setup(port);
    await createClaimedRun(lifecycle, 'run-multi');
    const opts = {
      state: new InMemoryRuntimeState('thread-1'),
      agent: HARNESS_AGENT,
      scope: { orgId: 'org-1', agentId: HARNESS_AGENT.id, sourceIds: [], threadId: 'thread-1' },
      paths: { cwd: '/tmp', allow: ['/tmp'] },
    };
    await engine.execute('run-multi', opts);
    const parked1 = await lifecycle.get('run-multi');
    expect(parked1).toMatchObject({ status: 'needs_input', interruptId: 'ask-1' });
    if (parked1 === null) {
      throw new Error('run-multi was not parked');
    }
    await lifecycle.transition('run-multi', parked1.leaseEpoch, {
      from: 'needs_input',
      to: 'queued',
      interruptId: null,
      events: [{ type: 'hitl.answer', interruptId: 'ask-1', payload: { approved: true } }],
    });
    await lifecycle.claim('run-multi', 'node-1', 60_000);
    await engine.execute('run-multi', opts);
    expect(calls[1]?.resume).toEqual({ askId: 'ask-1', payload: { approved: true } });
    const parked2 = await lifecycle.get('run-multi');
    expect(parked2).toMatchObject({ status: 'needs_input', interruptId: 'ask-2' });
    if (parked2 === null) {
      throw new Error('run-multi was not parked on second ask');
    }
    await lifecycle.transition('run-multi', parked2.leaseEpoch, {
      from: 'needs_input',
      to: 'queued',
      interruptId: null,
      events: [
        {
          type: 'hitl.answer',
          interruptId: 'ask-2',
          payload: { approved: false },
          rejected: true,
          note: 'no',
        },
      ],
    });
    await lifecycle.claim('run-multi', 'node-1', 60_000);
    await engine.execute('run-multi', opts);
    expect(calls[2]?.resume).toEqual({
      askId: 'ask-2',
      payload: { approved: false },
      rejected: true,
      note: 'no',
    });
    expect((await lifecycle.get('run-multi'))?.status).toBe('completed');
    const journal = await events.listByRun('run-multi');
    expect(journal.filter((event) => event.type === 'ask').map((event) => event.askId)).toEqual([
      'ask-1',
      'ask-2',
    ]);
    expect(journal.at(-1)).toMatchObject({ type: 'run.completed' });
  });

  test('fails the run clearly when a driver rejects an unknown resume ask', async () => {
    const calls: HarnessRunInput[] = [];
    const port: HarnessRuntimePort = {
      run: async (input) => {
        calls.push(input);
        if (calls.length === 1) {
          return handleOf([
            {
              type: 'ask',
              askId: 'ask-1',
              schema: { type: 'object' },
              source: 'permission',
              prompt: 'continue?',
            },
          ]);
        }
        throw new Error('No pending permission request: ask-1');
      },
    };
    const { events, lifecycle, engine } = setup(port);
    await createClaimedRun(lifecycle, 'run-restart');
    const opts = {
      state: new InMemoryRuntimeState('thread-1'),
      agent: HARNESS_AGENT,
      scope: { orgId: 'org-1', agentId: HARNESS_AGENT.id, sourceIds: [], threadId: 'thread-1' },
      paths: { cwd: '/tmp', allow: ['/tmp'] },
    };
    await engine.execute('run-restart', opts);
    const parked = await lifecycle.get('run-restart');
    if (parked === null) {
      throw new Error('run-restart was not parked');
    }
    await lifecycle.transition('run-restart', parked.leaseEpoch, {
      from: 'needs_input',
      to: 'queued',
      interruptId: null,
      events: [{ type: 'hitl.answer', interruptId: 'ask-1', payload: { approved: true } }],
    });
    await lifecycle.claim('run-restart', 'node-1', 60_000);
    await engine.execute('run-restart', opts);
    expect((await lifecycle.get('run-restart'))?.status).toBe('failed');
    const journal = await events.listByRun('run-restart');
    expect(journal.at(-1)).toMatchObject({
      type: 'run.failed',
      message: expect.stringContaining('No pending permission request: ask-1'),
    });
  });

  test('maps harness run.cancelled into a terminal cancelled event', async () => {
    const port: HarnessRuntimePort = {
      run: async () => handleOf([{ type: 'run.cancelled', reason: 'user_stop' }]),
    };
    const { events, lifecycle, engine } = setup(port);
    await createClaimedRun(lifecycle, 'run-cancel');
    await engine.execute('run-cancel', {
      state: new InMemoryRuntimeState('thread-1'),
      agent: HARNESS_AGENT,
      scope: { orgId: 'org-1', agentId: HARNESS_AGENT.id, sourceIds: [], threadId: 'thread-1' },
    });
    expect((await lifecycle.get('run-cancel'))?.status).toBe('cancelled');
    expect((await events.listByRun('run-cancel')).at(-1)).toMatchObject({
      type: 'run.cancelled',
      reason: 'user_stop',
    });
  });

  test('fails when harness runtime is missing or driver fails', async () => {
    const { lifecycle, engine } = setup({
      run: async () => handleOf([{ type: 'run.failed', code: 'boom', message: 'driver failed' }]),
    });
    await createClaimedRun(lifecycle, 'run-3');
    await engine.execute('run-3', {
      state: new InMemoryRuntimeState('thread-1'),
      agent: HARNESS_AGENT,
      scope: { orgId: 'org-1', agentId: HARNESS_AGENT.id, sourceIds: [], threadId: 'thread-1' },
    });
    const record = await lifecycle.get('run-3');
    expect(record?.status).toBe('failed');

    const noHarness = setup(undefined);
    await createClaimedRun(noHarness.lifecycle, 'run-4');
    await noHarness.engine.execute('run-4', {
      state: new InMemoryRuntimeState('thread-1'),
      agent: HARNESS_AGENT,
      scope: { orgId: 'org-1', agentId: HARNESS_AGENT.id, sourceIds: [], threadId: 'thread-1' },
    });
    expect((await noHarness.lifecycle.get('run-4'))?.status).toBe('failed');
  });
});
