import { describe, expect, test } from 'bun:test';
import { InMemoryRuntimeState } from '../adapters/in-memory-runtime-state.ts';
import type { AgentDefinition } from '../domain/agent-definition.ts';
import { codedRunError } from '../domain/errors.ts';
import type { Event } from '../domain/snapshot.ts';
import type { ModelsPort } from '../ports/models.ts';
import { compileOrThrow } from './compile.ts';
import { type GraphOpts, startGraph } from './graph.ts';
import { executeMap, type MapEmission, type MapNodeSpec, prepareMap } from './graph-map.ts';

const MODELS: ModelsPort = {
  get: async () => ({
    name: 'test',
    driver: 'openai-compatible',
    enabled: true,
    model: { name: 'test', context_length: 128000 },
  }),
};

const AGENT: AgentDefinition = {
  id: 'parent',
  prompts: { main: { instructions: 'parent' } },
  model: { provider: 'test', model: 'test' },
  graph: {
    nodes: {
      start: { type: 'core:start' },
      map: {
        type: 'control:map',
        items: '$state.items',
        enter: 'work',
        body: ['work'],
        concurrency: 'sequential',
      },
      work: { type: 'control:yield', value: '$input' },
      end: { type: 'core:end' },
    },
    edges: [
      { from: 'start', to: 'map' },
      { from: 'map', to: 'end' },
    ],
  },
};

const NODE: MapNodeSpec = {
  type: 'control:map',
  items: '$state.items',
  enter: 'work',
  body: ['work'],
  concurrency: 'sequential',
};

async function* noChild(): AsyncGenerator<Event> {}

describe('map worker child run', () => {
  test('a failed child setup journals exactly one terminal run.failed', async () => {
    const state = new InMemoryRuntimeState('session-map');
    const journal: Event[] = [];
    const parent: GraphOpts = {
      agent: AGENT,
      input: null,
      state,
      models: MODELS,
      toolRegistry: new Map(),
      plan: compileOrThrow(AGENT),
      toolMessages: 'barrier',
      agents: { resolve: () => undefined },
      ensureChildRun: async () => {
        throw codedRunError('child_setup_failed', 'child setup exploded');
      },
      childJournal: (_spawnId, event) => {
        journal.push(event);
      },
    };
    const slots = { input: null, state: { items: ['one'] }, output: null, resume: null };
    const prepared = prepareMap(NODE, parent, slots, 'map-node');
    const emissions: MapEmission[] = [];
    for await (const emission of executeMap(prepared, parent, slots.state, noChild)) {
      emissions.push(emission);
    }

    const workerId = emissions.find((emission) => emission.type === 'map.item.started')?.metadata
      .workerId;
    expect(workerId).toBeString();
    expect(emissions.find((emission) => emission.type === 'map.item.failed')?.metadata.code).toBe(
      'child_setup_failed',
    );
    const failed = journal.filter((event) => event.type === 'run.failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]?.runId).toBe(workerId);
    expect(failed[0]?.metadata).toEqual({
      code: 'child_setup_failed',
      message: 'child setup exploded',
    });
  });
});

describe('map worker run wiring', () => {
  test('child opts keep the worker runId, snapshot runId and model gate', async () => {
    const state = new InMemoryRuntimeState('session-map-gate');
    const parent: GraphOpts = {
      agent: AGENT,
      input: null,
      state,
      models: MODELS,
      toolRegistry: new Map(),
      plan: compileOrThrow(AGENT),
      toolMessages: 'barrier',
      agents: { resolve: () => undefined },
    };
    const gate = { quota: {}, concurrency: {} } as never;
    const liveCapabilities = {
      initialRevision: 4,
      current: async () => ({ revision: 4, baseRegistry: new Map(), packRegistrations: [] }),
    };
    const universe = { registrations: [], baseRegistry: new Map(), roster: [] } as never;
    const skills = {} as never;
    const slots = { input: null, state: { items: ['one'] }, output: null, resume: null };
    const prepared = prepareMap(NODE, parent, slots, 'map-node');
    let captured: GraphOpts | undefined;
    const childRunner = (opts: GraphOpts) => {
      captured = opts;
      return (async function* () {})();
    };
    const emissions: MapEmission[] = [];
    for await (const emission of executeMap(
      prepared,
      {
        ...parent,
        modelGate: gate,
        liveCapabilities,
        liveCapabilityRevision: 4,
        universe,
        skills,
      },
      slots.state,
      childRunner,
    )) {
      emissions.push(emission);
    }
    const workerId = emissions.find((e) => e.type === 'map.item.started')?.metadata.workerId;
    expect(workerId).toBeString();
    expect(captured?.runId).toBe(workerId);
    expect(captured?.modelGate).toBe(gate);
    expect(captured?.liveCapabilities).toBeUndefined();
    expect(captured?.liveCapabilityRevision).toBeUndefined();
    expect(captured?.universe).toBe(universe);
    expect(captured?.skills).toBeUndefined();
    expect(captured?.toolRegistry.size).toBe(0);
    const snapshot = await captured?.state.load();
    expect(snapshot?.runId).toBe(workerId);
  });

  test('prepareMap caps worker maxTokens to parent remaining token budget', () => {
    const state = new InMemoryRuntimeState('session-map-cap');
    const budgetedAgent: AgentDefinition = {
      ...AGENT,
      budget: { maxSteps: 20, maxTokens: 1000, policy: 'error' },
    };
    const parent: GraphOpts = {
      agent: budgetedAgent,
      input: null,
      state,
      models: MODELS,
      toolRegistry: new Map(),
      plan: compileOrThrow(budgetedAgent),
      toolMessages: 'barrier',
      agents: { resolve: () => undefined },
    };
    const slots = { input: null, state: { items: ['a', 'b'] }, output: null, resume: null };
    const prepared = prepareMap(NODE, parent, slots, 'map-node', 350);
    expect(prepared.workerDef.budget?.maxTokens).toBe(350);
  });

  test('executeMap sums worker tokens from child snapshots and notifies parent callback', async () => {
    const state = new InMemoryRuntimeState('session-map-tokens');
    const parent: GraphOpts = {
      agent: AGENT,
      input: null,
      state,
      models: MODELS,
      toolRegistry: new Map(),
      plan: compileOrThrow(AGENT),
      toolMessages: 'barrier',
      agents: { resolve: () => undefined },
    };
    const slots = { input: null, state: { items: ['a', 'b', 'c'] }, output: null, resume: null };
    const prepared = prepareMap(NODE, parent, slots, 'map-node');
    const deltas: number[] = [];
    const childRunner = (opts: GraphOpts): AsyncIterable<Event> => ({
      [Symbol.asyncIterator]() {
        let done = false;
        return {
          async next() {
            if (!done) {
              done = true;
              const snap = await opts.state.load();
              if (snap) {
                snap.status = 'completed';
                snap.state = { messages: [{ role: 'assistant', content: 'ok' }] };
                snap.cursor.budget = {
                  steps: 1,
                  tokens: 250,
                  startedAt: Date.now(),
                };
                await opts.state.commit(snap, [], { kind: 'recorded', sequence: 1 });
              }
            }
            return { done: true, value: undefined };
          },
        };
      },
    });

    const iter = executeMap(prepared, parent, slots.state, childRunner, (delta) => {
      deltas.push(delta);
    });
    let step = await iter.next();
    while (!step.done) {
      step = await iter.next();
    }
    expect(step.value.tokens).toBe(750);
    expect(deltas).toEqual([250, 250, 250]);
  });

  test('startGraph control:map adds worker token usage back into parent budget and enforces maxTokens', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = Object.assign(
      async () => {
        const encoder = new TextEncoder();
        const chunks = [
          JSON.stringify({
            id: 'c1',
            object: 'chat.completion.chunk',
            created: 1,
            model: 'test',
            choices: [{ index: 0, delta: { role: 'assistant', content: 'worker answer' } }],
          }),
          JSON.stringify({
            id: 'c1',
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
      const mapAgent: AgentDefinition = {
        id: 'parent-map',
        prompts: { main: { instructions: 'parent' } },
        model: { provider: 'prov', model: 'main-model' },
        budget: { maxSteps: 20, maxTokens: 100, policy: 'error' },
        state: { initial: { items: ['a', 'b'], messages: [] } },
        graph: {
          nodes: {
            start: { type: 'core:start' },
            map: {
              type: 'control:map',
              items: '$state.items',
              enter: 'worker_llm',
              body: ['worker_llm', 'worker_yield'],
              concurrency: 'sequential',
            },
            worker_llm: {
              type: 'llm:generate',
              prompt: 'main',
              messages: '$state.messages',
              tools: [],
            },
            worker_yield: { type: 'control:yield', value: '$output' },
            after: { type: 'control:assign', patch: { done: true } },
            end: { type: 'core:end' },
          },
          edges: [
            { from: 'start', to: 'map' },
            { from: 'worker_llm', to: 'worker_yield' },
            { from: 'map', to: 'after' },
            { from: 'after', to: 'end' },
          ],
        },
      };
      const state = new InMemoryRuntimeState('session-map-parent-budget');
      const events: Event[] = [];
      for await (const ev of startGraph({
        agent: mapAgent,
        input: null,
        state,
        models: fetchModels,
        toolRegistry: new Map(),
        plan: compileOrThrow(mapAgent),
        toolMessages: 'barrier',
        agents: { resolve: () => undefined },
      })) {
        events.push(ev);
      }
      const failed = events.find((e) => e.type === 'run.failed');
      expect(failed).toBeDefined();
      expect((failed?.metadata as Record<string, unknown>)?.code).toBe('budget_exceeded');
      expect((failed?.metadata as Record<string, unknown>)?.kind).toBe('tokens');
      const snap = await state.load();
      expect(snap?.cursor.budget?.tokens).toBe(120);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
