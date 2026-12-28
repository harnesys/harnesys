import { describe, expect, test } from 'bun:test';
import { InMemoryRunEventStore } from '../adapters/in-memory-run-event-store.ts';
import { InMemoryRunLifecycleStore } from '../adapters/in-memory-run-lifecycle-store.ts';
import { InMemoryRuntimeState } from '../adapters/in-memory-runtime-state.ts';
import type { AgentDefinition } from '../domain/agent-definition.ts';
import type { HookBinding } from '../domain/hook.ts';
import { NOOP_LOGGER } from '../ports/logger.ts';
import type { ModelsPort } from '../ports/models.ts';
import type { ToolDefinition } from '../ports/tools.ts';
import { createBackgroundSpawnRegistry, createRunEngine } from './run-engine.ts';

const MODELS: ModelsPort = {
  get: async () =>
    ({
      name: 'test',
      driver: 'openai-compatible',
      enabled: true,
      model: { name: 'test', context_length: 128000 },
    }) as never,
};

describe('createBackgroundSpawnRegistry stability', () => {
  test('clears all tracked entries on abortAll and aborts running spawns', async () => {
    const registry = createBackgroundSpawnRegistry();
    const controller = new AbortController();
    let aborted = false;
    controller.signal.addEventListener('abort', () => {
      aborted = true;
    });
    void registry.track({
      runId: 'run-1',
      threadId: 'thread-1',
      spawnId: 'spawn-1',
      agentId: 'child',
      controller,
      run: () => new Promise(() => {}),
    });
    expect(registry.list('run-1')).toHaveLength(1);
    registry.abortAll('shutdown');
    expect(aborted).toBe(true);
    expect(registry.list('run-1')).toEqual([]);
    expect(registry.listByThread('thread-1')).toEqual([]);
    expect(registry.hasRunning()).toBe(false);
  });

  test('compacts bulky output/effects/toolUse while keeping lightweight status fields', async () => {
    const registry = createBackgroundSpawnRegistry();
    await registry.track({
      runId: 'run-1',
      threadId: 'thread-1',
      spawnId: 'spawn-1',
      agentId: 'child',
      agentName: 'Child',
      controller: new AbortController(),
      run: async () => ({
        agentId: 'child',
        spawnId: 'spawn-1',
        output: { huge: 'x'.repeat(1024) },
        usage: { steps: 3, tokens: 500 },
        effects: { entries: [{ tool: 'write_file', ok: true }], omitted: 0 },
        toolUse: { total: 2, used: ['write_file'], unused: ['read_file'] },
      }),
    });
    registry.compact?.('run-1', 'spawn-1');
    const [handle] = registry.list('run-1');
    expect(handle?.status).toBe('done');
    expect(handle?.agentName).toBe('Child');
    expect(handle?.usage).toEqual({ steps: 3, tokens: 500 });
    expect(handle?.output).toBeUndefined();
    expect(handle?.effects).toBeUndefined();
    expect(handle?.toolUse).toBeUndefined();
  });

  test('evicts settled entries by TTL and maxSettled limit without evicting running spawns', async () => {
    let clock = 1_000;
    const registry = createBackgroundSpawnRegistry(undefined, {
      settledTtlMs: 500,
      maxSettled: 2,
      now: () => clock,
    });
    for (let i = 1; i <= 3; i += 1) {
      clock += 10;
      await registry.track({
        runId: `run-${i}`,
        threadId: 'thread-1',
        spawnId: `spawn-${i}`,
        agentId: 'child',
        controller: new AbortController(),
        run: async () => ({ agentId: 'child', spawnId: `spawn-${i}`, output: i }),
      });
    }
    expect(registry.listByThread('thread-1').map((h) => h.spawnId)).toEqual(['spawn-2', 'spawn-3']);

    // Add a running spawn and advance clock past TTL for settled entries.
    const runningController = new AbortController();
    void registry.track({
      runId: 'run-live',
      threadId: 'thread-1',
      spawnId: 'spawn-live',
      agentId: 'child',
      controller: runningController,
      run: () => new Promise(() => {}),
    });
    clock += 1_000;
    expect(registry.listByThread('thread-1').map((h) => h.spawnId)).toEqual(['spawn-live']);
    registry.abortAll('cleanup');
  });
});

describe('createRunEngine stability', () => {
  test('strips bulky fields from settled background handles after backgroundReport is delivered', async () => {
    const events = new InMemoryRunEventStore();
    const lifecycle = new InMemoryRunLifecycleStore(events);
    await lifecycle.create({
      runId: 'parent-run',
      threadId: 'thread-1',
      agentId: 'parent',
      agentName: 'parent',
    });
    await lifecycle.claim('parent-run', 'node-1', 60_000);

    const writeTool: ToolDefinition = {
      name: 'write_note',
      description: 'write note',
      input: { type: 'object', properties: {} },
      sideEffect: 'write',
      execute: async () => 'written',
    };
    const child: AgentDefinition = {
      id: 'child',
      prompts: { main: { instructions: 'work' } },
      graph: {
        nodes: {
          start: { type: 'core:start' },
          act: { type: 'tool:call', name: 'write_note', args: {} },
          end: { type: 'core:end' },
        },
        edges: [
          { from: 'start', to: 'act' },
          { from: 'act', to: 'end' },
        ],
      },
    };
    const parent: AgentDefinition = {
      id: 'parent',
      prompts: { main: { instructions: 'delegate' } },
      state: {
        initial: {
          spawns: [
            { agentId: 'child', input: 'go', spawnId: 'spawn-compact', budget: { maxSteps: 5 } },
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

    let deliveredPayload: { output?: unknown; effects?: unknown; toolUse?: unknown } | undefined;
    const engine = createRunEngine({
      lifecycle,
      events,
      instanceId: 'node-1',
      models: MODELS,
      toolRegistry: new Map([[writeTool.name, writeTool]]),
      toolMessages: 'ordered',
      agents: { resolve: (id) => (id === 'child' ? child : undefined) },
      backgroundReport: async (input) => {
        deliveredPayload = {
          output: input.output,
          effects: input.effects,
          toolUse: input.toolUse,
        };
      },
      logger: NOOP_LOGGER,
    });

    await engine.execute('parent-run', {
      state: new InMemoryRuntimeState('thread-1'),
      agent: parent,
      permissions: { 'tool:write_note': 'allow' },
    });
    await engine.whenIdle();

    expect(deliveredPayload).toBeDefined();
    expect(deliveredPayload?.effects).toBeDefined();
    expect(deliveredPayload?.toolUse).toBeDefined();
    const [handle] = engine.backgroundListByThread('thread-1');
    expect(handle?.status).toBe('done');
    expect(handle?.output).toBeUndefined();
    expect(handle?.effects).toBeUndefined();
    expect(handle?.toolUse).toBeUndefined();

    engine.stop();
    expect(engine.backgroundListByThread('thread-1')).toEqual([]);
  });

  test('releases cached hook entries on abort and prunes terminal runs', async () => {
    const events = new InMemoryRunEventStore();
    const lifecycle = new InMemoryRunLifecycleStore(events);
    await lifecycle.create({
      runId: 'parked-run',
      threadId: 'thread-1',
      agentId: 'agent-1',
      agentName: 'agent-1',
    });
    await lifecycle.claim('parked-run', 'node-1', 60_000);

    const askTool: ToolDefinition = {
      name: 'pause_tool',
      description: 'parks run',
      input: { type: 'object', properties: {} },
      interactive: true,
      execute: async () => 'done',
    };
    const agent: AgentDefinition = {
      id: 'agent-1',
      prompts: {},
      graph: {
        nodes: {
          start: { type: 'core:start' },
          ask: { type: 'tool:call', name: 'pause_tool', args: {} },
          end: { type: 'core:end' },
        },
        edges: [
          { from: 'start', to: 'ask' },
          { from: 'ask', to: 'end' },
        ],
      },
    };
    const binding: HookBinding = {
      id: 'hook-1',
      origin: 'host',
      event: 'PreToolUse',
      handler: { type: 'command', command: 'true' },
      vars: { pluginRoot: '/tmp', pluginData: '/tmp' },
    };

    const engine = createRunEngine({
      lifecycle,
      events,
      instanceId: 'node-1',
      models: MODELS,
      toolRegistry: new Map([[askTool.name, askTool]]),
      toolMessages: 'ordered',
      agents: { resolve: () => undefined },
      hooks: [binding],
      logger: NOOP_LOGGER,
    });

    await engine.execute('parked-run', {
      state: new InMemoryRuntimeState('thread-1'),
      agent,
    });
    // Abort on a parked run must safely close and release its cached hook entry without throwing.
    engine.abort('parked-run', 'cancelled');
    engine.stop();
  });
});
