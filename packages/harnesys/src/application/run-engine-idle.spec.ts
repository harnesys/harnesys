import { describe, expect, test } from 'bun:test';
import { InMemoryRunEventStore } from '../adapters/in-memory-run-event-store.ts';
import { InMemoryRunLifecycleStore } from '../adapters/in-memory-run-lifecycle-store.ts';
import { InMemoryRuntimeState } from '../adapters/in-memory-runtime-state.ts';
import type { AgentDefinition } from '../domain/agent-definition.ts';
import { NOOP_LOGGER } from '../ports/logger.ts';
import type { ModelsPort } from '../ports/models.ts';
import { createRunEngine } from './run-engine.ts';

const MODELS: ModelsPort = {
  get: async () =>
    ({
      name: 'test',
      driver: 'openai-compatible',
      enabled: true,
      model: { name: 'test', context_length: 128000 },
    }) as never,
};

const CHILD: AgentDefinition = {
  id: 'child',
  prompts: { main: { instructions: 'work' } },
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
  prompts: { main: { instructions: 'delegate' } },
  state: {
    initial: {
      spawns: [{ agentId: 'child', input: 'task', spawnId: 'spawn-1', budget: { maxSteps: 10 } }],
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

describe('run engine idle', () => {
  test('whenIdle waits for background reports to settle', async () => {
    const events = new InMemoryRunEventStore();
    const lifecycle = new InMemoryRunLifecycleStore(events);
    await lifecycle.create({
      runId: 'parent-run',
      threadId: 'thread-1',
      agentId: 'parent',
      agentName: 'parent',
    });
    await lifecycle.claim('parent-run', 'node-1', 60_000);
    let releaseReport = (): void => {};
    const reportGate = new Promise<void>((resolve) => {
      releaseReport = resolve;
    });
    const reports: string[] = [];
    const engine = createRunEngine({
      lifecycle,
      events,
      instanceId: 'node-1',
      models: MODELS,
      toolRegistry: new Map(),
      toolMessages: 'ordered',
      agents: { resolve: (id) => (id === 'child' ? CHILD : undefined) },
      backgroundReport: (input) => {
        reports.push(input.spawnId);
        return reportGate;
      },
      logger: NOOP_LOGGER,
    });
    await engine.execute('parent-run', {
      state: new InMemoryRuntimeState('thread-1'),
      agent: PARENT,
    });
    let idle = false;
    const waiting = engine.whenIdle().then(() => {
      idle = true;
    });
    for (let attempt = 0; attempt < 100 && reports.length === 0; attempt += 1) {
      await Bun.sleep(5);
    }
    expect(reports).toEqual(['spawn-1']);
    expect(idle).toBe(false);
    releaseReport();
    await waiting;
    expect(idle).toBe(true);
  });
});
