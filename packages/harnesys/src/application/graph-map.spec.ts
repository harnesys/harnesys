import { describe, expect, test } from 'bun:test';
import { InMemoryRuntimeState } from '../adapters/in-memory-runtime-state.ts';
import type { AgentDefinition } from '../domain/agent-definition.ts';
import { codedRunError } from '../domain/errors.ts';
import type { Event } from '../domain/snapshot.ts';
import type { ModelsPort } from '../ports/models.ts';
import { compileOrThrow } from './compile.ts';
import type { GraphOpts } from './graph.ts';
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
});
