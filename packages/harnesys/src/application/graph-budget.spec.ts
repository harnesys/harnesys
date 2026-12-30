import { describe, expect, test } from 'bun:test';
import { InMemoryRuntimeState } from '../adapters/in-memory-runtime-state.ts';
import type { AgentBudget, AgentDefinition } from '../domain/agent-definition.ts';
import type { Event } from '../domain/snapshot.ts';
import type { ModelsPort } from '../ports/models.ts';
import type { ToolDefinition } from '../ports/tools.ts';
import { compileOrThrow } from './compile.ts';
import { type GraphOpts, startGraph } from './graph.ts';
import { MAX_HANDOFF_HOPS, mergeHandoffBudget } from './graph-handoff.ts';
import { parseSpawnBudget } from './graph-spawn.ts';
import { createBackgroundSpawnRegistry } from './run-engine.ts';
import { validateStructural } from './validate.ts';

const MODELS: ModelsPort = {
  get: async () => ({
    name: 'test',
    driver: 'openai-compatible',
    enabled: true,
    model: { name: 'test', context_length: 128000 },
  }),
};

const ECHO: ToolDefinition = {
  name: 'echo',
  description: 'echo back',
  input: { type: 'object', properties: {} },
  execute: () => 'done',
};

function agentOf(budget: AgentBudget): AgentDefinition {
  return {
    id: 'agent-1',
    prompts: { main: { instructions: 'work' } },
    model: { provider: 'test', model: 'test' },
    budget,
    graph: {
      nodes: {
        start: { type: 'core:start' },
        think: {
          type: 'llm:generate',
          prompt: 'main',
          messages: '$state.messages',
          tools: ['echo'],
        },
        act: { type: 'tool:call', calls: '$output.toolCalls', concurrency: 'parallel' },
        end: { type: 'core:end' },
      },
      edges: [
        { from: 'start', to: 'think' },
        { from: 'think', to: 'act', when: '$output.finishReason = "tool-calls"' },
        { from: 'think', to: 'end', when: '$output.finishReason = "stop"' },
        { from: 'think', to: 'end' },
        { from: 'act', to: 'think' },
      ],
    },
  };
}

async function run(
  state: InMemoryRuntimeState,
  agent: AgentDefinition,
  opts: Partial<GraphOpts> = {},
): Promise<Event[]> {
  const events: Event[] = [];
  for await (const ev of startGraph({
    agent,
    input: null,
    state,
    models: MODELS,
    toolRegistry: new Map([[ECHO.name, ECHO]]),
    plan: compileOrThrow(agent),
    toolMessages: 'barrier',
    agents: { resolve: () => undefined },
    ...opts,
  })) {
    events.push(ev);
  }
  return events;
}

function interrupts(events: Event[]): Event[] {
  return events.filter((ev) => ev.type === 'interrupt.triggered');
}

function meta(ev: Event): Record<string, unknown> {
  return (ev.metadata ?? {}) as Record<string, unknown>;
}

async function resumeWith(
  state: InMemoryRuntimeState,
  agent: AgentDefinition,
  ev: Event,
  payload: unknown,
): Promise<Event[]> {
  const snap = await state.load();
  return run(state, agent, {
    startNodeId: snap?.cursor.interrupt?.nodeId,
    outputHint: snap?.cursor.interrupt?.output ?? null,
    resumePayload: payload,
    resumeInterruptId: String(meta(ev).interruptId ?? ''),
  });
}

describe('budget approval', () => {
  test('parks the run with a dedup-safe interrupt id', async () => {
    const state = new InMemoryRuntimeState('session-1');
    const agent = agentOf({ maxSteps: 2, policy: 'ask' });
    const events = await run(state, agent);
    const stops = interrupts(events);
    expect(stops).toHaveLength(1);
    expect(meta(stops[0] as Event).source).toBe('budget');
    expect(meta(stops[0] as Event).kind).toBe('steps');
    expect(String(meta(stops[0] as Event).interruptId)).toMatch(/^budget\/.+\/1$/);
    expect(meta(stops[0] as Event).extendDefault).toBe(1);
    const snap = await state.load();
    expect(snap?.status).toBe('needs_input');
    expect(snap?.cursor.budget?.stops).toBe(1);
  });

  test('an approval extends the limit and the run continues', async () => {
    const state = new InMemoryRuntimeState('session-1');
    const agent = agentOf({ maxSteps: 2, policy: 'ask' });
    const first = await run(state, agent);
    const stop = interrupts(first)[0] as Event;
    const before = (await state.load())?.cursor.budget?.steps ?? 0;
    const second = await resumeWith(state, agent, stop, { approved: true, extend: 5 });
    const extended = second.find((ev) => ev.type === 'budget.extended');
    expect(extended).toBeDefined();
    expect(meta(extended as Event)).toMatchObject({ kind: 'steps', amount: 5 });
    expect(second.filter((ev) => ev.type === 'model.completed').length).toBeGreaterThan(0);
    const completion = second.find((ev) => ev.type === 'model.completed') as Event;
    expect(meta(completion).toolCalls).toBeDefined();
    const snap = await state.load();
    expect(snap?.cursor.budget?.extend).toEqual({ steps: 5 });
    expect(snap?.cursor.budget?.steps ?? 0).toBeGreaterThan(before);
  });

  test('an approval without an amount takes the default extension', async () => {
    const state = new InMemoryRuntimeState('session-1');
    const agent = agentOf({ maxSteps: 2, policy: 'ask' });
    const first = await run(state, agent);
    const stop = interrupts(first)[0] as Event;
    const second = await resumeWith(state, agent, stop, { approved: true });
    const extended = second.find((ev) => ev.type === 'budget.extended');
    expect(meta(extended as Event).amount).toBe(1);
    expect((await state.load())?.cursor.budget?.extend).toEqual({ steps: 1 });
  });

  test('two consecutive approvals get their own interrupt ids', async () => {
    const state = new InMemoryRuntimeState('session-1');
    const agent = agentOf({ maxSteps: 2, deadlineMs: 50, policy: 'ask' });
    const first = await run(state, agent);
    const firstStop = interrupts(first)[0] as Event;
    expect(meta(firstStop).kind).toBe('steps');
    await new Promise<void>((r) => setTimeout(r, 80));
    const second = await resumeWith(state, agent, firstStop, { approved: true, extend: 10 });
    const secondStop = interrupts(second)[0] as Event;
    expect(secondStop).toBeDefined();
    expect(meta(secondStop).kind).toBe('deadline');
    expect(meta(secondStop).interruptId).not.toBe(meta(firstStop).interruptId);
    const snap = await state.load();
    expect(snap?.cursor.budget?.stops).toBe(2);
    expect(snap?.cursor.budget?.extend).toEqual({ steps: 10 });
    const third = await resumeWith(state, agent, secondStop, { approved: true });
    const thirdStop = interrupts(third)[0] as Event;
    expect(thirdStop).toBeDefined();
    expect(meta(thirdStop).interruptId).not.toBe(meta(secondStop).interruptId);
    expect((await state.load())?.cursor.budget?.stops).toBe(3);
  });

  test('close now ends the run with the final report', async () => {
    const state = new InMemoryRuntimeState('session-1');
    const agent = agentOf({ maxSteps: 2, policy: 'ask' });
    const first = await run(state, agent);
    const stop = interrupts(first)[0] as Event;
    const second = await resumeWith(state, agent, stop, { approved: true, close: true });
    const failed = second.find((ev) => ev.type === 'run.failed');
    expect(failed).toBeDefined();
    expect(meta(failed as Event).code).toBe('budget_exceeded');
    expect(String(meta(failed as Event).text ?? '')).not.toBe('');
    const completions = second.filter((ev) => ev.type === 'model.completed');
    expect(completions).toHaveLength(1);
    expect(meta(completions[0] as Event).toolCalls).toBeUndefined();
  });

  test('close on exhaustion ends the run with a report instead of parking', async () => {
    const state = new InMemoryRuntimeState('session-1');
    const agent = agentOf({ maxSteps: 2, policy: 'ask', closeOnExhaustion: true });
    const events = await run(state, agent);
    expect(interrupts(events)).toHaveLength(0);
    expect(events.some((ev) => ev.type === 'budget.closing')).toBe(true);
    const failed = events.find((ev) => ev.type === 'run.failed');
    expect(failed).toBeDefined();
    expect(meta(failed as Event).code).toBe('budget_exceeded');
  });

  test('a sandboxed child closes with the report instead of a bare budget failure', async () => {
    const state = new InMemoryRuntimeState('session-1');
    const agent = agentOf({ maxSteps: 3 });
    const events = await run(state, agent, { headless: true });
    const failed = events.find((ev) => ev.type === 'run.failed');
    expect(failed).toBeDefined();
    expect(meta(failed as Event).code).toBe('budget_exceeded');
    expect(String(meta(failed as Event).text ?? '')).not.toBe('');
    const snap = await state.load();
    expect(snap?.status).toBe('budget_exceeded');
    const rec = (snap?.state ?? {}) as Record<string, unknown>;
    const msgs = rec.messages as Record<string, unknown>[];
    expect(msgs[msgs.length - 1]).toMatchObject({ role: 'assistant', content: 'hello' });
  });

  test('a denied approval cancels the run', async () => {
    const state = new InMemoryRuntimeState('session-1');
    const agent = agentOf({ maxSteps: 2, policy: 'ask' });
    const first = await run(state, agent);
    const stop = interrupts(first)[0] as Event;
    const snap = await state.load();
    const second = await run(state, agent, {
      startNodeId: snap?.cursor.interrupt?.nodeId,
      resumePayload: { approved: false },
      resumeInterruptId: String(meta(stop).interruptId ?? ''),
      rejected: true,
    });
    expect(second.some((ev) => ev.type === 'run.cancelled')).toBe(true);
  });
});

const CHILD: AgentDefinition = {
  id: 'child-1',
  prompts: { main: { instructions: 'work' } },
  model: { provider: 'test', model: 'test' },
  budget: { maxSteps: 50, policy: 'ask' },
  graph: {
    nodes: {
      start: { type: 'core:start' },
      think: { type: 'llm:generate', prompt: 'main', messages: '$state.messages' },
      end: { type: 'core:end' },
    },
    edges: [
      { from: 'start', to: 'think' },
      { from: 'think', to: 'end' },
    ],
  },
};

function parentAgent(budget: AgentBudget, spawns: unknown[]): AgentDefinition {
  return {
    id: 'agent-1',
    prompts: { main: { instructions: 'work' } },
    model: { provider: 'test', model: 'test' },
    budget,
    state: { initial: { spawns } },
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
}

describe('spawn budget', () => {
  test('a spawn call without a budget fails the node with spawn_budget_required', async () => {
    const state = new InMemoryRuntimeState('session-1');
    const agent = parentAgent({ maxSteps: 20, policy: 'ask' }, [
      { agentId: 'child-1', input: 'a' },
    ]);
    let thrown: unknown;
    try {
      await run(state, agent, {
        agents: { resolve: (id) => (id === 'child-1' ? CHILD : undefined) },
        backgroundSpawns: createBackgroundSpawnRegistry(),
        backgroundReport: () => {},
      });
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as { code?: string }).code).toBe('spawn_budget_required');
  });

  test('a spawn budget accepts maxSteps only', () => {
    expect(parseSpawnBudget({ maxSteps: 0 })).toEqual({
      error: 'budget.maxSteps must be a positive integer',
    });
    expect(parseSpawnBudget({})).toEqual({
      error: 'budget.maxSteps is required: cap children by maxSteps only',
    });
    expect(parseSpawnBudget({ maxSteps: 10, maxTokens: 320000 })).toEqual({
      error: 'budget.maxTokens is not allowed for spawns: cap children by maxSteps only',
    });
    expect(parseSpawnBudget({ maxSteps: 10, deadlineMs: 60000 })).toEqual({
      error: 'budget.deadlineMs is not allowed for spawns: cap children by maxSteps only',
    });
    expect(parseSpawnBudget({ maxSteps: 10 })).toEqual({
      budget: { maxSteps: 10 },
    });
  });
});

describe('control:handoff limits and budget preservation', () => {
  function pingPongAgent(id: string, targetId: string, budget?: AgentBudget): AgentDefinition {
    return {
      id,
      prompts: { main: { instructions: id } },
      model: { provider: 'test', model: 'test' },
      ...(budget === undefined ? {} : { budget }),
      graph: {
        nodes: {
          start: { type: 'core:start' },
          hop: { type: 'control:handoff', agentId: targetId, input: '$input' },
          end: { type: 'core:end' },
        },
        edges: [
          { from: 'start', to: 'hop' },
          { from: 'hop', to: 'end' },
        ],
      },
    };
  }

  test('blocks A <-> B ping-pong handoffs at MAX_HANDOFF_HOPS (16)', async () => {
    const a = pingPongAgent('agent-a', 'agent-b');
    const b = pingPongAgent('agent-b', 'agent-a');
    const state = new InMemoryRuntimeState('session-handoff-loop');
    const events: Event[] = [];
    let thrown: unknown;
    try {
      for await (const ev of startGraph({
        agent: a,
        input: 'hi',
        state,
        models: MODELS,
        toolRegistry: new Map(),
        plan: compileOrThrow(a),
        toolMessages: 'barrier',
        agents: {
          resolve: (id) => {
            if (id === 'agent-a') {
              return a;
            }
            return id === 'agent-b' ? b : undefined;
          },
        },
      })) {
        events.push(ev);
      }
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as { code?: string }).code).toBe('handoff_limit_exceeded');
    expect(events.filter((e) => e.type === 'agent.handoff')).toHaveLength(MAX_HANDOFF_HOPS);
  });

  test('preserves stricter effective budget across handoffs and never drops parent budget', async () => {
    const startedAt = 1_000_000;
    const dropped = mergeHandoffBudget(
      {
        budget: { maxSteps: 10, maxTokens: 5000, deadlineMs: 30_000, policy: 'error' },
        steps: 3,
        tokens: 1000,
        startedAt,
      },
      undefined,
    );
    expect(dropped.budget?.maxSteps).toBe(10);
    expect(dropped.budget?.maxTokens).toBe(5000);
    expect(dropped.budget?.deadlineMs).toBe(30_000);
    expect(dropped.deadlineAt).toBe(startedAt + 30_000);

    const clamped = mergeHandoffBudget(
      {
        budget: { maxSteps: 10, maxTokens: 5000, deadlineMs: 30_000, policy: 'error' },
        steps: 3,
        tokens: 1000,
        startedAt,
        extend: { steps: 5 },
      },
      { maxSteps: 100, maxTokens: 2000, deadlineMs: 60_000 },
    );
    expect(clamped.budget?.maxSteps).toBe(15);
    expect(clamped.budget?.maxTokens).toBe(2000);
    expect(clamped.budget?.deadlineMs).toBe(30_000);
    expect(clamped.extend).toBeUndefined();

    // Runtime end-to-end: A (maxSteps: 4) hands off to B (no budget) -> B still hits budget_exceeded
    const targetNoBudget: AgentDefinition = {
      id: 'agent-b',
      prompts: { main: { instructions: 'b' } },
      model: { provider: 'test', model: 'test' },
      state: { initial: { count: 0 } },
      graph: {
        nodes: {
          start: { type: 'core:start' },
          work: { type: 'control:assign', patch: { count: 1 } },
          back: { type: 'control:assign', patch: { count: 2 } },
          end: { type: 'core:end' },
        },
        edges: [
          { from: 'start', to: 'work' },
          { from: 'work', to: 'back' },
          { from: 'back', to: 'end' },
        ],
      },
    };
    const parentWithBudget = pingPongAgent('agent-a', 'agent-b', { maxSteps: 2, policy: 'error' });
    const state = new InMemoryRuntimeState('session-handoff-budget');
    const events: Event[] = [];
    for await (const ev of startGraph({
      agent: parentWithBudget,
      input: 'go',
      state,
      models: MODELS,
      toolRegistry: new Map(),
      plan: compileOrThrow(parentWithBudget),
      toolMessages: 'barrier',
      agents: { resolve: (id) => (id === 'agent-b' ? targetNoBudget : undefined) },
    })) {
      events.push(ev);
    }
    const failed = events.find((e) => e.type === 'run.failed');
    expect(failed).toBeDefined();
    expect(meta(failed as Event).code).toBe('budget_exceeded');
  });
});

describe('control:goto cycle validation', () => {
  function gotoAgent(target: string, budget?: AgentBudget): AgentDefinition {
    return {
      id: 'goto-agent',
      prompts: {},
      ...(budget === undefined ? {} : { budget }),
      state: { initial: { next: 'work' } },
      graph: {
        nodes: {
          start: { type: 'core:start' },
          work: { type: 'control:assign', patch: { next: 'work' } },
          jump: { type: 'control:goto', target },
          end: { type: 'core:end' },
        },
        edges: [
          { from: 'start', to: 'work' },
          { from: 'work', to: 'jump' },
        ],
      },
    };
  }

  test('detects static control:goto cycle and requires a budget', () => {
    const noBudget = validateStructural(gotoAgent('"work"'));
    expect(noBudget.some((d) => d.code === 'cycle_budget')).toBe(true);

    const withBudget = validateStructural(gotoAgent('"work"', { maxSteps: 10 }));
    expect(withBudget.some((d) => d.code === 'cycle_budget')).toBe(false);
  });

  test('allows acyclic static control:goto without budget', () => {
    const diags = validateStructural(gotoAgent('"end"'));
    expect(diags.some((d) => d.code === 'cycle_budget')).toBe(false);
  });

  test('treats dynamic control:goto target as a potential cycle requiring a budget', () => {
    const noBudget = validateStructural(gotoAgent('$state.next'));
    expect(noBudget.some((d) => d.code === 'cycle_budget')).toBe(true);

    const withBudget = validateStructural(gotoAgent('$state.next', { maxSteps: 10 }));
    expect(withBudget.some((d) => d.code === 'cycle_budget')).toBe(false);
  });
});

describe('closingPhase suppression cap', () => {
  test('caps closingPhase pending suppressions on non-LLM loops and forces budget_exceeded', async () => {
    const agent: AgentDefinition = {
      id: 'closing-loop',
      prompts: { main: { instructions: 'unused' } },
      model: { provider: 'test', model: 'test' },
      budget: { maxSteps: 2, policy: 'error', closeOnExhaustion: true },
      state: { initial: { n: 0 } },
      graph: {
        nodes: {
          start: { type: 'core:start' },
          spin: { type: 'control:assign', patch: { n: 1 } },
          jump: { type: 'control:goto', target: '"spin"' },
          unusedLlm: { type: 'llm:generate', prompt: 'main', tools: [] },
          end: { type: 'core:end' },
        },
        edges: [
          { from: 'start', to: 'spin' },
          { from: 'spin', to: 'jump' },
          { from: 'unusedLlm', to: 'end' },
        ],
      },
    };
    const state = new InMemoryRuntimeState('session-closing-cap');
    const events = await run(state, agent);
    const failed = events.find((e) => e.type === 'run.failed');
    expect(failed).toBeDefined();
    expect(meta(failed as Event).code).toBe('budget_exceeded');
    const snap = await state.load();
    expect(snap?.status).toBe('budget_exceeded');
    expect(snap?.cursor.budget?.steps ?? 0).toBeLessThanOrEqual(6);
  });
});

describe('structured-output repair loop budget accounting', () => {
  test('accounts for usage tokens and stops with budget_exceeded inside repair loop', async () => {
    const originalFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = Object.assign(
      async () => {
        fetchCalls += 1;
        const encoder = new TextEncoder();
        const chunks = [
          JSON.stringify({
            id: `c-${fetchCalls}`,
            object: 'chat.completion.chunk',
            created: 1,
            model: 'test',
            choices: [{ index: 0, delta: { role: 'assistant', content: 'not valid json' } }],
          }),
          JSON.stringify({
            id: `c-${fetchCalls}`,
            object: 'chat.completion.chunk',
            created: 1,
            model: 'test',
            choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
            usage: { prompt_tokens: 40, completion_tokens: 20, total_tokens: 60 },
          }),
        ];
        const stream = new ReadableStream({
          start(controller) {
            for (const chunk of chunks) {
              controller.enqueue(encoder.encode(`data: ${chunk}\n\n`));
            }
            controller.enqueue(encoder.encode('data: [DONE]\n\n'));
            controller.close();
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        });
      },
      { preconnect: originalFetch.preconnect },
    );

    try {
      const fetchModels: ModelsPort = {
        get: async () =>
          ({
            name: 'main-model',
            driver: 'openai-compatible',
            apiUrl: 'http://127.0.0.1:9/v1',
            enabled: true,
            model: { name: 'main-model', context_length: 128000 },
          }) as never,
      };
      const agent: AgentDefinition = {
        id: 'repair-budget',
        prompts: { main: { instructions: 'return json' } },
        model: { provider: 'prov', model: 'main-model' },
        budget: { maxSteps: 20, maxTokens: 100, policy: 'error' },
        generation: { structuredOutputRepairAttempts: 5 },
        graph: {
          nodes: {
            start: { type: 'core:start' },
            think: {
              type: 'llm:generate',
              prompt: 'main',
              tools: [],
              output: {
                type: 'object',
                properties: { score: { type: 'integer' } },
                required: ['score'],
              },
            },
            end: { type: 'core:end' },
          },
          edges: [
            { from: 'start', to: 'think' },
            { from: 'think', to: 'end' },
          ],
        },
      };
      const state = new InMemoryRuntimeState('session-repair-budget');
      const events = await run(state, agent, { models: fetchModels });
      const failed = events.find((e) => e.type === 'run.failed');
      expect(failed).toBeDefined();
      expect(meta(failed as Event).code).toBe('budget_exceeded');
      expect(meta(failed as Event).kind).toBe('tokens');
      expect(fetchCalls).toBe(2);
      const snap = await state.load();
      expect(snap?.cursor.budget?.tokens).toBe(120);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
