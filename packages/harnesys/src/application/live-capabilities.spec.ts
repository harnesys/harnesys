import { describe, expect, test } from 'bun:test';
import { InMemoryRuntimeState } from '../adapters/in-memory-runtime-state.ts';
import type { AgentDefinition } from '../domain/agent-definition.ts';
import type { Event } from '../domain/snapshot.ts';
import type { ModelsPort } from '../ports/models.ts';
import type { ToolDefinition } from '../ports/tools.ts';
import { projectToolRegistry, resolveCapabilitySet } from './capability-set.ts';
import { compileOrThrow } from './compile.ts';
import { type GraphOpts, startGraph } from './graph.ts';
import type { LiveCapabilities, LiveCapabilitySource } from './live-capabilities.ts';
import { createLoadToolsTool } from './tools/create-load-tools-tool.ts';

const MODELS: ModelsPort = {
  get: async () => ({
    name: 'test',
    driver: 'openai-compatible',
    enabled: true,
    model: { name: 'test', context_length: 128000 },
  }),
};

function toolOf(name: string, execute: () => unknown): ToolDefinition {
  return {
    name,
    description: name,
    input: { type: 'object', properties: {} },
    execute,
  };
}

const AGENT: AgentDefinition = {
  id: 'agent-live',
  prompts: {},
  model: { provider: 'test', model: 'test' },
  graph: {
    nodes: {
      start: { type: 'core:start' },
      activate: { type: 'tool:call', name: 'activate', args: {} },
      old: { type: 'tool:call', name: 'oldtool', args: {} },
      fresh: { type: 'tool:call', name: 'newtool', args: {} },
      end: { type: 'core:end' },
    },
    edges: [
      { from: 'start', to: 'activate' },
      { from: 'activate', to: 'old' },
      { from: 'old', to: 'fresh' },
      { from: 'fresh', to: 'end' },
    ],
  },
};

async function runLive(): Promise<Event[]> {
  let revision = 1;
  let baseRegistry = new Map<string, ToolDefinition>([
    ['activate', toolOf('activate', () => 'activated')],
    ['oldtool', toolOf('oldtool', () => 'old')],
  ]);
  const source: LiveCapabilitySource = {
    initialRevision: 1,
    async current(): Promise<LiveCapabilities> {
      return {
        revision,
        baseRegistry,
        packRegistrations: [],
        versions: { skills: 1, plugins: 1, mcp: 1, packs: 0 },
      };
    },
  };
  // The activate call swaps the live host revision to a set that drops oldtool and adds newtool.
  baseRegistry = new Map(baseRegistry);
  baseRegistry.set(
    'activate',
    toolOf('activate', () => {
      revision = 2;
      baseRegistry = new Map([['newtool', toolOf('newtool', () => 'fresh result')]]);
      return 'activated';
    }),
  );
  const universe = {
    registrations: [],
    baseRegistry: new Map(baseRegistry),
    roster: [],
    makeLoadTools: (registry: Parameters<typeof projectToolRegistry>[0]) =>
      createLoadToolsTool(projectToolRegistry(registry)),
  };
  const initialSet = resolveCapabilitySet(AGENT, universe);
  const toolRegistry = projectToolRegistry(initialSet.registry);
  const state = new InMemoryRuntimeState('thread-live');
  state.hydrate({
    sessionId: 'thread-live',
    runId: 'run-live',
    definitionHash: 'def',
    planHash: 'plan',
    sequence: 0,
    status: 'running',
    runtimeVersion: '1',
    initialInput: null,
    state: { loadedTools: ['oldtool'] },
    cursor: { nodes: {} },
  } as never);
  const events: Event[] = [];
  for await (const event of startGraph({
    agent: AGENT,
    input: null,
    state,
    models: MODELS,
    toolRegistry,
    plan: compileOrThrow(AGENT),
    toolMessages: 'barrier',
    paths: { cwd: '/', threadDir: '/', allow: ['/'], write: ['/'] },
    agents: { resolve: () => undefined },
    universe,
    capabilitySet: initialSet,
    liveCapabilities: source,
    liveCapabilityRevision: 1,
  } satisfies GraphOpts)) {
    events.push(event);
  }
  return events;
}

describe('live capabilities', () => {
  test('refresh swaps tool definitions between steps and records revision/versions', async () => {
    const events = await runLive();
    const toolEvents = events.filter(
      (event) => event.type === 'tool.completed' || event.type === 'tool.failed',
    );
    const byName = (name: string) =>
      toolEvents.find((event) => (event.metadata as { name?: string } | undefined)?.name === name);
    expect(byName('activate')?.metadata).toMatchObject({
      capabilityRevision: 1,
      capabilityVersions: { skills: 1, plugins: 1, mcp: 1, packs: 0 },
    });
    expect(byName('newtool')?.metadata).toMatchObject({
      capabilityRevision: 2,
      capabilityVersions: { skills: 1, plugins: 1, mcp: 1, packs: 0 },
    });
    expect(byName('oldtool')?.metadata).toMatchObject({
      capabilityRevision: 2,
      output: expect.stringContaining('tool_unavailable'),
    });
  });
});

describe('live capabilities in map workers', () => {
  test('a live revision change does not give tools to a tool-less map worker', async () => {
    let echoRuns = 0;
    let currentCalls = 0;
    const echo = toolOf('echo', () => {
      echoRuns += 1;
      return 'ran';
    });
    const mapAgent: AgentDefinition = {
      id: 'parent-map',
      prompts: {},
      graph: {
        nodes: {
          start: { type: 'core:start' },
          map: {
            type: 'control:map',
            items: '$state.items',
            enter: 'work',
            body: ['work', 'yieldWork'],
            concurrency: 'sequential',
          },
          work: { type: 'tool:call', name: 'echo', args: {} },
          yieldWork: { type: 'control:yield', value: '$output' },
          end: { type: 'core:end' },
        },
        edges: [
          { from: 'start', to: 'map' },
          { from: 'map', to: 'end' },
          { from: 'work', to: 'yieldWork' },
        ],
      },
    };
    const source: LiveCapabilitySource = {
      initialRevision: 1,
      async current(): Promise<LiveCapabilities> {
        currentCalls += 1;
        return {
          revision: currentCalls === 1 ? 1 : 2,
          baseRegistry: new Map([['echo', echo]]),
          packRegistrations: [],
        };
      },
    };
    const universe = {
      registrations: [],
      baseRegistry: new Map([['echo', echo]]),
      roster: [],
      makeLoadTools: (registry: Parameters<typeof projectToolRegistry>[0]) =>
        createLoadToolsTool(projectToolRegistry(registry)),
    };
    const initialSet = resolveCapabilitySet(mapAgent, universe);
    const state = new InMemoryRuntimeState('thread-map-live');
    state.hydrate({
      sessionId: 'thread-map-live',
      runId: 'run-map-live',
      definitionHash: 'def',
      planHash: 'plan',
      sequence: 0,
      status: 'running',
      runtimeVersion: '1',
      initialInput: null,
      state: { items: ['one'] },
      cursor: { nodes: {} },
    } as never);
    const events: Event[] = [];
    for await (const event of startGraph({
      agent: mapAgent,
      input: null,
      state,
      models: MODELS,
      toolRegistry: projectToolRegistry(initialSet.registry),
      plan: compileOrThrow(mapAgent),
      toolMessages: 'barrier',
      agents: { resolve: () => undefined },
      universe,
      capabilitySet: initialSet,
      liveCapabilities: source,
      liveCapabilityRevision: 1,
    } satisfies GraphOpts)) {
      events.push(event);
    }
    expect(echoRuns).toBe(0);
    expect(currentCalls).toBeGreaterThan(1);
    expect(events.some((event) => event.type === 'map.started')).toBe(true);
  });
});
