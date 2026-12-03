import { describe, expect, test } from 'bun:test';
import { InMemoryRuntimeState } from '../adapters/in-memory-runtime-state.ts';
import type { AgentDefinition } from '../domain/agent-definition.ts';
import type { Event } from '../domain/snapshot.ts';
import type { AgentsResolve } from '../ports/create-runtime.ts';
import type { ModelsPort } from '../ports/models.ts';
import { compileOrThrow } from './compile.ts';
import { startGraph } from './graph.ts';

const MODELS: ModelsPort = {
  get: async () => ({
    name: 'test',
    driver: 'openai-compatible',
    enabled: true,
    model: { name: 'test', context_length: 128000 },
  }),
};

const TARGET: AgentDefinition = {
  id: 'created-mid-run',
  prompts: { main: { instructions: 'target' } },
  model: { provider: 'test', model: 'test' },
  graph: {
    nodes: {
      start: { type: 'core:start' },
      end: { type: 'core:end' },
    },
    edges: [{ from: 'start', to: 'end' }],
  },
};

const PARENT: AgentDefinition = {
  id: 'parent',
  prompts: { main: { instructions: 'parent' } },
  model: { provider: 'test', model: 'test' },
  state: { initial: { handoffAgentId: TARGET.id } },
  graph: {
    nodes: {
      start: { type: 'core:start' },
      handoff: { type: 'control:handoff', agentId: '$state.handoffAgentId', input: '$input' },
      end: { type: 'core:end' },
    },
    edges: [
      { from: 'start', to: 'handoff' },
      { from: 'handoff', to: 'end' },
    ],
  },
};

describe('control:handoff roster', () => {
  test('an agent created earlier in the same run is a valid handoff target', async () => {
    let refreshCalls = 0;
    const stale: AgentsResolve = { resolve: () => undefined, list: () => [] };
    const fresh: AgentsResolve = {
      resolve: (id) => (id === TARGET.id ? TARGET : undefined),
      list: () => [{ id: TARGET.id, name: TARGET.id }],
    };
    const agents: AgentsResolve = {
      ...stale,
      refresh: async () => {
        refreshCalls += 1;
        return fresh;
      },
    };
    const events: Event[] = [];
    for await (const event of startGraph({
      agent: PARENT,
      input: null,
      state: new InMemoryRuntimeState('session-handoff'),
      models: MODELS,
      toolRegistry: new Map(),
      plan: compileOrThrow(PARENT),
      toolMessages: 'barrier',
      agents,
    })) {
      events.push(event);
    }

    expect(refreshCalls).toBe(1);
    expect(
      events.some(
        (event) =>
          event.type === 'agent.handoff' &&
          (event.metadata as { agentId?: string } | undefined)?.agentId === TARGET.id,
      ),
    ).toBe(true);
    expect(events.some((event) => event.type === 'run.completed')).toBe(true);
    expect(events.filter((event) => event.type === 'run.failed')).toEqual([]);
  });
});
