import { afterEach, describe, expect, test } from 'bun:test';
import { AgentConfigSchema } from '@harnesys/contracts';
import { InMemoryRuntimeState } from '../adapters/in-memory-runtime-state.ts';
import type { AgentDefinition } from '../domain/agent-definition.ts';
import type { HookBinding, HookEffect, HookPayload } from '../domain/hook.ts';
import type { Event } from '../domain/snapshot.ts';
import type { ModelsPort } from '../ports/models.ts';
import { compileOrThrow } from './compile.ts';
import { startGraph } from './graph.ts';
import type { BackgroundReportInput } from './graph-spawn.ts';
import { createHookBus } from './hooks/bus.ts';
import type { HookEmitCtx } from './hooks/emit-hook.ts';
import { createBackgroundSpawnRegistry } from './run-engine.ts';
import { validateStructural } from './validate.ts';

const MODELS: ModelsPort = {
  get: async () =>
    ({
      name: 'main-model',
      driver: 'openai-compatible',
      apiUrl: 'http://127.0.0.1:9/v1',
      enabled: true,
      model: { name: 'main-model', context_length: 128000 },
    }) as never,
};

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(`data: ${chunk}\n\n`));
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function stopSse(): Response {
  return sseResponse([
    JSON.stringify({
      id: 'c1',
      object: 'chat.completion.chunk',
      created: 1,
      model: 'main-model',
      choices: [{ index: 0, delta: { role: 'assistant', content: 'done' } }],
    }),
    JSON.stringify({
      id: 'c1',
      object: 'chat.completion.chunk',
      created: 1,
      model: 'main-model',
      choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
    }),
  ]);
}

function stopAgent(maxStopAttempts?: number): AgentDefinition {
  return {
    id: 'agent-1',
    prompts: { main: { instructions: 'work' } },
    model: { provider: 'prov', model: 'main-model' },
    budget: { maxSteps: 20, policy: 'error' },
    ...(maxStopAttempts === undefined ? {} : { maxStopAttempts }),
    graph: {
      nodes: {
        start: { type: 'core:start' },
        think: {
          type: 'llm:generate',
          prompt: 'main',
          messages: '$state.messages',
        },
        end: { type: 'core:end' },
      },
      edges: [
        { from: 'start', to: 'think' },
        { from: 'think', to: 'end' },
      ],
    },
  };
}

function hookCtx(
  event: 'Stop' | 'SubagentStop',
  fn: (payload: HookPayload) => HookEffect[] | undefined,
): { ctx: HookEmitCtx; payloads: HookPayload[] } {
  const payloads: HookPayload[] = [];
  const bindings: HookBinding[] = [
    {
      id: 'hook-1',
      origin: 'host',
      event,
      handler: {
        type: 'inline',
        fn: (payload) => {
          payloads.push(payload);
          return fn(payload);
        },
      },
      vars: { pluginRoot: '', pluginData: '' },
    },
  ];
  const bus = createHookBus({
    bindings,
    ctx: { cwd: '', projectDir: '', envBase: {} },
  });
  return {
    payloads,
    ctx: {
      bus,
      sessionId: 'session-1',
      runId: 'run-1',
      agentId: 'agent-1',
      threadId: 'session-1',
      cwd: process.cwd(),
      permissionMode: 'default',
    },
  };
}

function bodyText(raw: string): string {
  const parsed = JSON.parse(raw) as {
    messages?: Array<{ content?: unknown }>;
  };
  return String(parsed.messages?.map((m) => String(m.content ?? '')).join('\n') ?? '');
}

async function runStopGraph(input: {
  agent: AgentDefinition;
  hooks: HookEmitCtx;
}): Promise<{ events: Event[]; bodies: string[]; state: InMemoryRuntimeState }> {
  const state = new InMemoryRuntimeState('session-1');
  const bodies: string[] = [];
  globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
    bodies.push(String(init?.body ?? ''));
    return stopSse();
  }) as typeof fetch;
  const events: Event[] = [];
  for await (const ev of startGraph({
    agent: input.agent,
    input: { text: 'hi' },
    state,
    models: MODELS,
    toolRegistry: new Map(),
    plan: compileOrThrow(input.agent),
    toolMessages: 'barrier',
    paths: { cwd: process.cwd() },
    agents: { resolve: () => undefined },
    hooks: input.hooks,
  })) {
    events.push(ev);
  }
  return { events, bodies, state };
}

describe('Stop hook block', () => {
  test('blocking returns control to the model with the reason and retries', async () => {
    const { ctx, payloads } = hookCtx('Stop', (_payload) => {
      if (payloads.length === 1) {
        return [{ kind: 'block', reason: 'verify tests first' }];
      }
      return [];
    });
    const { events, bodies, state } = await runStopGraph({ agent: stopAgent(), hooks: ctx });
    expect(bodies).toHaveLength(2);
    expect(bodies.some((raw) => raw.includes('[stop-hook]'))).toBe(true);
    expect(bodies.some((raw) => raw.includes('verify tests first'))).toBe(true);
    expect(payloads.map((payload) => payload.stop_attempt)).toEqual([0, 1]);
    expect(events.some((ev) => ev.type === 'run.completed')).toBe(true);
    expect(events.some((ev) => ev.type === 'hook.stop_exhausted')).toBe(false);
    const snap = await state.load();
    const messages = (snap?.state.messages ?? []) as Array<{ content?: unknown }>;
    expect(
      messages.some((message) => String(message.content ?? '').startsWith('[stop-hook]')),
    ).toBe(true);
  });

  test('default limit retries three times then records hook.stop_exhausted', async () => {
    const { ctx, payloads } = hookCtx('Stop', () => [{ kind: 'block', reason: 'still broken' }]);
    const { events, bodies } = await runStopGraph({ agent: stopAgent(), hooks: ctx });
    expect(bodies).toHaveLength(4);
    expect(payloads.map((payload) => payload.stop_attempt)).toEqual([0, 1, 2, 3]);
    const exhausted = events.filter((ev) => ev.type === 'hook.stop_exhausted');
    expect(exhausted).toHaveLength(1);
    expect(exhausted[0]?.metadata).toMatchObject({
      reason: 'still broken',
      attempts: 3,
      maxStopAttempts: 3,
    });
    expect(events.some((ev) => ev.type === 'run.completed')).toBe(true);
  });

  test('maxStopAttempts 1 retries once and 0 finishes immediately', async () => {
    const one = hookCtx('Stop', () => [{ kind: 'block', reason: 'retry once' }]);
    const oneRun = await runStopGraph({ agent: stopAgent(1), hooks: one.ctx });
    expect(oneRun.bodies).toHaveLength(2);
    expect(one.payloads.map((payload) => payload.stop_attempt)).toEqual([0, 1]);
    expect(oneRun.events.filter((ev) => ev.type === 'hook.stop_exhausted')).toHaveLength(1);

    const zero = hookCtx('Stop', () => [{ kind: 'block', reason: 'no retry' }]);
    const zeroRun = await runStopGraph({ agent: stopAgent(0), hooks: zero.ctx });
    expect(zeroRun.bodies).toHaveLength(1);
    expect(zero.payloads.map((payload) => payload.stop_attempt)).toEqual([0]);
    expect(zeroRun.bodies.some((raw) => raw.includes('[stop-hook]'))).toBe(false);
    expect(zeroRun.events.filter((ev) => ev.type === 'hook.stop_exhausted')).toHaveLength(1);
  });

  test('stop wins over block in the same outcome', async () => {
    const { ctx } = hookCtx('Stop', () => [
      { kind: 'block', reason: 'keep working' },
      { kind: 'stop', reason: 'halt now' },
    ]);
    const { events, bodies } = await runStopGraph({ agent: stopAgent(), hooks: ctx });
    expect(bodies).toHaveLength(1);
    const completed = events.find((ev) => ev.type === 'run.completed');
    expect(completed?.metadata).toMatchObject({
      text: 'halt now',
      stoppedByHook: true,
    });
    expect(events.some((ev) => ev.type === 'hook.stop_exhausted')).toBe(false);
  });
});

describe('SubagentStop hook block', () => {
  test('block reruns the child step and counts the limit per spawn', async () => {
    const { ctx, payloads } = hookCtx('SubagentStop', () => [
      { kind: 'block', reason: 'child check failed' },
    ]);
    const child: AgentDefinition = {
      id: 'child',
      prompts: { main: { instructions: 'work' } },
      model: { provider: 'prov', model: 'main-model' },
      graph: {
        nodes: {
          start: { type: 'core:start' },
          think: {
            type: 'llm:generate',
            prompt: 'main',
            messages: '$state.messages',
          },
          end: { type: 'core:end' },
        },
        edges: [
          { from: 'start', to: 'think' },
          { from: 'think', to: 'end' },
        ],
      },
    };
    const parent: AgentDefinition = {
      id: 'parent',
      prompts: { main: { instructions: 'work' } },
      maxStopAttempts: 1,
      state: {
        initial: {
          spawns: [
            {
              agentId: 'child',
              input: 'go',
              spawnId: 'spawn-1',
              budget: { maxSteps: 10 },
            },
          ],
        },
      },
      graph: {
        nodes: {
          start: { type: 'core:start' },
          spawn: { type: 'control:spawn', calls: '$state.spawns' },
          end: { type: 'core:end' },
        },
        edges: [
          { from: 'start', to: 'spawn' },
          { from: 'spawn', to: 'end' },
        ],
      },
    };
    const state = new InMemoryRuntimeState('session-1');
    const bodies: string[] = [];
    globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
      bodies.push(String(init?.body ?? ''));
      return stopSse();
    }) as typeof fetch;
    const registry = createBackgroundSpawnRegistry();
    const reports: BackgroundReportInput[] = [];
    const journal: Event[] = [];
    for await (const _ev of startGraph({
      agent: parent,
      input: null,
      state,
      runId: 'run-1',
      models: MODELS,
      toolRegistry: new Map(),
      plan: compileOrThrow(parent),
      toolMessages: 'barrier',
      paths: { cwd: process.cwd() },
      agents: {
        resolve: (id) => (id === 'child' ? child : undefined),
        list: () => [{ id: 'child', name: 'child' }],
      },
      hooks: ctx,
      backgroundSpawns: registry,
      backgroundReport: (report) => reports.push(report),
      childJournal: (_spawnId, ev) => journal.push(ev),
    })) {
      // parent graph finishes after it starts the background child
    }
    for (let i = 0; i < 200 && reports.length === 0; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(reports).toHaveLength(1);
    expect(reports[0]?.error).toBeUndefined();
    expect(bodies).toHaveLength(2);
    expect(bodies.some((raw) => bodyText(raw).includes('[stop-hook]'))).toBe(true);
    expect(payloads.map((payload) => payload.stop_attempt)).toEqual([0, 1]);
    const exhausted = journal.filter((ev) => ev.type === 'hook.stop_exhausted');
    expect(exhausted).toHaveLength(1);
    expect(exhausted[0]?.metadata).toMatchObject({
      reason: 'child check failed',
      attempts: 1,
      maxStopAttempts: 1,
    });
    const childSnap = await state.child('spawn-1').load();
    const messages = (childSnap?.state.messages ?? []) as Array<{ content?: unknown }>;
    expect(
      messages.some((message) => String(message.content ?? '').startsWith('[stop-hook]')),
    ).toBe(true);
  });
});

describe('maxStopAttempts validation', () => {
  test('rejects negative and non-integer values', () => {
    for (const value of [-1, 1.5]) {
      const diags = validateStructural({ ...stopAgent(), maxStopAttempts: value });
      expect(
        diags.some(
          (diag) =>
            diag.severity === 'error' &&
            diag.path === 'maxStopAttempts' &&
            diag.message.includes('non-negative integer'),
        ),
      ).toBe(true);
      const configResult = AgentConfigSchema.safeParse({ maxStopAttempts: value });
      expect(configResult.success).toBe(false);
    }
  });
});
