import { describe, expect, test } from 'bun:test';
import { InMemoryRuntimeState } from '../adapters/in-memory-runtime-state.ts';
import type { AgentDefinition } from '../domain/agent-definition.ts';
import type { PackRegistration } from '../domain/pack.ts';
import { definePack, registerPack } from '../domain/pack.ts';
import type { Event } from '../domain/snapshot.ts';
import type { ModelsPort } from '../ports/models.ts';
import type { ToolDefinition } from '../ports/tools.ts';
import { compileOrThrow } from './compile.ts';
import { type GraphOpts, startGraph } from './graph.ts';
import type {
  BackgroundReportInput,
  BackgroundSpawnRegistry,
  ChildRunner,
  SpawnCall,
} from './graph-spawn.ts';
import { fallbackScope, type PackRunOutput } from './packs/pack-run.ts';
import { createBackgroundSpawnRegistry } from './run-engine.ts';

const MODELS: ModelsPort = {
  get: async () => ({
    name: 'test',
    driver: 'openai-compatible',
    enabled: true,
    model: { name: 'test', context_length: 128000 },
  }),
};

let pingCount = 0;
let gate: Promise<void> | null = null;
let releaseChild: (() => void) | null = null;
function openGate(): void {
  gate = new Promise<void>((resolve) => {
    releaseChild = resolve;
  });
}
function closeGate(): void {
  releaseChild?.();
  gate = null;
  releaseChild = null;
}
const CHILD_PING: ToolDefinition = {
  name: 'ping',
  description: 'slow side effect',
  input: { type: 'object', properties: {} },
  execute: async () => {
    if (gate !== null) {
      await gate;
    }
    pingCount += 1;
    return 'pong';
  },
};

const CHILD: AgentDefinition = {
  id: 'child',
  prompts: {},
  graph: {
    nodes: {
      start: { type: 'core:start' },
      act: { type: 'tool:call', name: 'ping', args: {} },
      end: { type: 'core:end' },
    },
    edges: [
      { from: 'start', to: 'act' },
      { from: 'act', to: 'end' },
    ],
  },
};

const CHILD_INVALID: AgentDefinition = {
  id: 'child',
  prompts: {},
  graph: {
    nodes: {
      start: { type: 'core:start' },
      second: { type: 'core:start' },
      end: { type: 'core:end' },
    },
    edges: [{ from: 'start', to: 'end' }],
  },
};

const CHILD_UPLOAD: ToolDefinition = {
  name: 'upload',
  description: 'mutating side effect',
  input: { type: 'object', properties: {} },
  sideEffect: 'write',
  execute: async () => '201 Created id=42',
};
const CHILD_HOLD: ToolDefinition = {
  name: 'hold',
  description: 'blocks until the gate opens',
  input: { type: 'object', properties: {} },
  execute: async () => {
    if (gate !== null) {
      await gate;
    }
    return 'held';
  },
};
const CHILD_WAITER: ToolDefinition = {
  name: 'waiter',
  description: 'interactive wait',
  input: { type: 'object', properties: {} },
  interactive: true,
  execute: async () => 'never',
};
const CHILD_EXTRA: ToolDefinition = {
  name: 'extra',
  description: 'never used',
  input: { type: 'object', properties: {} },
  sideEffect: 'read',
  execute: async () => 'unused',
};
const CHILD_WRITING: AgentDefinition = {
  id: 'child',
  prompts: {},
  graph: {
    nodes: {
      start: { type: 'core:start' },
      upload: { type: 'tool:call', name: 'upload', args: {} },
      hold: { type: 'tool:call', name: 'hold', args: {} },
      end: { type: 'core:end' },
    },
    edges: [
      { from: 'start', to: 'upload' },
      { from: 'upload', to: 'hold' },
      { from: 'hold', to: 'end' },
    ],
  },
};

async function waitUntil(predicate: () => boolean, attempts = 100): Promise<void> {
  for (let i = 0; i < attempts; i += 1) {
    if (predicate()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error('condition was not met in time');
}

function parentOf(spawnId: string, spawn: Pick<SpawnCall, 'workspace'> = {}): AgentDefinition {
  return {
    id: 'parent',
    prompts: { main: { instructions: 'work' } },
    model: { provider: 'test', model: 'test' },
    state: {
      initial: {
        spawns: [
          {
            agentId: 'child',
            input: 'go',
            spawnId,
            budget: { maxSteps: 10 },
            ...spawn,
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
    runId: 'run-1',
    models: MODELS,
    toolRegistry: new Map([[CHILD_PING.name, CHILD_PING]]),
    plan: compileOrThrow(agent),
    toolMessages: 'barrier',
    paths: { cwd: '/private/var/folders/9n/rd8dcm_j16g_hg2pv661mn3w0000gn/T/opencode' },
    agents: { resolve: (id) => (id === 'child' ? CHILD : undefined) },
    ...opts,
  })) {
    events.push(ev);
  }
  return events;
}
function failingChildRunner(): AsyncIterable<Event> {
  return {
    [Symbol.asyncIterator]() {
      return {
        next: () => Promise.reject(new Error('child exploded')),
      };
    },
  };
}

function failedChildRunnerWithReason(): ChildRunner {
  return (opts) => ({
    [Symbol.asyncIterator]() {
      let yielded = false;
      return {
        next: async (): Promise<IteratorResult<Event>> => {
          if (!yielded) {
            yielded = true;
            return {
              done: false,
              value: {
                eventId: 'ev-fail-1',
                type: 'run.failed',
                timestamp: Date.now(),
                sessionId: opts.state.sessionId,
                runId: opts.runId ?? '',
                agentId: 'child',
                sequence: 1,
                metadata: { code: 'model_error', message: 'provider returned 500 after 3 retries' },
              },
            };
          }
          return { done: true, value: undefined };
        },
      };
    },
  });
}

function needsInputChildRunner(): ChildRunner {
  return (opts) => ({
    [Symbol.asyncIterator]() {
      let committed = false;
      return {
        next: async (): Promise<IteratorResult<Event>> => {
          if (!committed) {
            committed = true;
            await opts.state.commit(
              {
                sessionId: opts.state.sessionId,
                runId: opts.runId ?? '',
                definitionHash: 'def',
                planHash: 'plan',
                sequence: 1,
                status: 'needs_input',
                runtimeVersion: '1',
                initialInput: null,
                state: {},
                cursor: {
                  nodes: {},
                  interrupt: {
                    interruptId: 'ask-1',
                    reason: 'allow tool:write_file?',
                    resumeSchema: { type: 'object' },
                    nodeId: 'act',
                    source: 'permission',
                    tool: {
                      name: 'write_file',
                      input: { path: 'out.txt' },
                      toolCallId: 'call-1',
                      operation: 'tool:write_file',
                      subject: { file: { path: '/work/repo/out.txt', action: 'edit' } },
                    },
                  },
                },
              },
              [],
              { kind: 'recorded', sequence: 1 },
            );
          }
          return { done: true, value: undefined };
        },
      };
    },
  });
}

describe('background spawn calls', () => {
  test('spawn children never block the node and settle via reports', async () => {
    pingCount = 0;
    openGate();
    const registry: BackgroundSpawnRegistry = createBackgroundSpawnRegistry();
    const reports: BackgroundReportInput[] = [];
    const state = new InMemoryRuntimeState('session-bg');
    const events = await run(state, parentOf('spawn-bg'), {
      backgroundSpawns: registry,
      backgroundReport: (input) => reports.push(input),
    });
    expect(events.some((ev) => ev.type === 'agent.spawned')).toBe(true);
    expect(events.some((ev) => ev.type === 'run.completed')).toBe(true);
    expect(pingCount).toBe(0);
    expect(registry.list('run-1')).toHaveLength(1);
    expect(registry.isTracked('run-1', 'spawn-bg')).toBe(true);
    expect(registry.listByThread('session-bg')).toHaveLength(1);
    closeGate();
    await waitUntil(() => reports.length > 0);
    expect(registry.listByThread('session-bg')[0]?.status).toBe('done');
    expect(pingCount).toBe(1);
    expect(reports[0]?.spawnId).toBe('spawn-bg');
    expect(reports[0]?.parentAgentId).toBe('parent');
  });

  test('the node output lists started children and never waits', async () => {
    pingCount = 0;
    openGate();
    const registry: BackgroundSpawnRegistry = createBackgroundSpawnRegistry();
    const reports: BackgroundReportInput[] = [];
    const state = new InMemoryRuntimeState('session-bg-note');
    await run(state, parentOf('spawn-note'), {
      backgroundSpawns: registry,
      backgroundReport: (input) => reports.push(input),
    });
    const snap = await state.load();
    const messages = ((snap?.state as Record<string, unknown>)?.messages ?? []) as {
      role: string;
      content: string;
    }[];
    const note = messages.find((m) => m.content.startsWith('Background spawns started'));
    expect(note?.content).toContain('spawn-note');
    expect(note?.content).toContain('steering message');
    expect(note?.content).toContain('do not call wait or poll for them');
    closeGate();
    await waitUntil(() => reports.length > 0);
  });

  test('background child failure carries the error into the report', async () => {
    pingCount = 0;
    gate = null;
    releaseChild = null;
    const registry: BackgroundSpawnRegistry = createBackgroundSpawnRegistry();
    const reports: BackgroundReportInput[] = [];
    const state = new InMemoryRuntimeState('session-bg-fail');
    const events = await run(state, parentOf('spawn-bg-fail'), {
      backgroundSpawns: registry,
      backgroundReport: (input) => reports.push(input),
      childRunner: failingChildRunner,
    });
    expect(events.some((ev) => ev.type === 'run.completed')).toBe(true);
    await waitUntil(() => reports.length > 0);
    expect(registry.listByThread('session-bg-fail')[0]?.status).toBe('failed');
    expect(registry.listByThread('session-bg-fail')[0]?.error?.message).toContain('child exploded');
    expect(reports[0]?.error?.message).toContain('child exploded');
  });

  test('a child ending failed carries the run.failed reason into the settle error', async () => {
    pingCount = 0;
    gate = null;
    releaseChild = null;
    const registry: BackgroundSpawnRegistry = createBackgroundSpawnRegistry();
    const reports: BackgroundReportInput[] = [];
    const state = new InMemoryRuntimeState('session-bg-reason');
    await run(state, parentOf('spawn-bg-reason'), {
      backgroundSpawns: registry,
      backgroundReport: (input) => reports.push(input),
      childRunner: failedChildRunnerWithReason(),
    });
    await waitUntil(() => reports.length > 0);
    expect(registry.listByThread('session-bg-reason')[0]?.status).toBe('failed');
    expect(registry.listByThread('session-bg-reason')[0]?.error?.code).toBe('model_error');
    expect(reports[0]?.error?.code).toBe('model_error');
    expect(reports[0]?.error?.message).toContain('provider returned 500 after 3 retries');
  });

  test('a child parked in needs_input journals a terminal run.failed matching the settle error', async () => {
    pingCount = 0;
    gate = null;
    releaseChild = null;
    const registry: BackgroundSpawnRegistry = createBackgroundSpawnRegistry();
    const reports: BackgroundReportInput[] = [];
    const journal: Event[] = [];
    const state = new InMemoryRuntimeState('session-bg-ask');
    await run(state, parentOf('spawn-bg-ask'), {
      backgroundSpawns: registry,
      backgroundReport: (input) => reports.push(input),
      childRunner: needsInputChildRunner(),
      childJournal: (_spawnId, ev) => {
        journal.push(ev);
      },
    });
    await waitUntil(() => reports.length > 0);
    expect(reports[0]?.spawnId).toBe('spawn-bg-ask');
    expect(reports[0]?.error?.code).toBe('delegated_ask');
    expect(reports[0]?.error?.message).toContain('write_file (tool:write_file)');
    expect(reports[0]?.error?.message).toContain('/work/repo/out.txt');
    expect(reports[0]?.error?.message).toContain('allowed roots');
    expect(registry.listByThread('session-bg-ask')[0]?.blocked).toEqual([
      { tool: 'write_file', reason: 'tool:write_file: allow tool:write_file?' },
    ]);
    const failed = journal.filter((ev) => ev.type === 'run.failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]?.runId).toBe('spawn-bg-ask');
    expect(failed[0]?.metadata).toMatchObject({
      code: 'delegated_ask',
      message: expect.stringContaining('write_file (tool:write_file)'),
    });
  });

  test('a delegated access failure journals a terminal run.failed matching the settle error', async () => {
    pingCount = 0;
    gate = null;
    releaseChild = null;
    const registry: BackgroundSpawnRegistry = createBackgroundSpawnRegistry();
    const reports: BackgroundReportInput[] = [];
    const journal: Event[] = [];
    const state = new InMemoryRuntimeState('session-bg-access');
    await run(
      state,
      parentOf('spawn-bg-access', { workspace: { kind: 'folder', path: '/root' } }),
      {
        backgroundSpawns: registry,
        backgroundReport: (input) => reports.push(input),
        delegatedAccessFor: async () => {
          throw Object.assign(new Error('spawn workspace /root is not permitted'), {
            code: 'spawn_workspace_invalid',
          });
        },
        childJournal: (_spawnId, ev) => {
          journal.push(ev);
        },
      },
    );
    await waitUntil(() => reports.length > 0);
    expect(reports[0]?.spawnId).toBe('spawn-bg-access');
    expect(reports[0]?.error?.code).toBe('spawn_workspace_invalid');
    expect(reports[0]?.error?.message).toBe('spawn workspace /root is not permitted');
    const failed = journal.filter((ev) => ev.type === 'run.failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]?.runId).toBe('spawn-bg-access');
    expect(failed[0]?.agentId).toBe('child');
    expect(failed[0]?.metadata).toMatchObject({
      code: 'spawn_workspace_invalid',
      message: 'spawn workspace /root is not permitted',
    });
  });

  test('a child compile failure journals a terminal run.failed matching the settle error', async () => {
    pingCount = 0;
    gate = null;
    releaseChild = null;
    const registry: BackgroundSpawnRegistry = createBackgroundSpawnRegistry();
    const reports: BackgroundReportInput[] = [];
    const journal: Event[] = [];
    const state = new InMemoryRuntimeState('session-bg-invalid');
    await run(state, parentOf('spawn-bg-invalid'), {
      backgroundSpawns: registry,
      backgroundReport: (input) => reports.push(input),
      agents: { resolve: (id) => (id === 'child' ? CHILD_INVALID : undefined) },
      childJournal: (_spawnId, ev) => {
        journal.push(ev);
      },
    });
    await waitUntil(() => reports.length > 0);
    expect(reports[0]?.spawnId).toBe('spawn-bg-invalid');
    expect(reports[0]?.error?.code).toBe('agent_invalid');
    expect(reports[0]?.error?.message).toContain('start_count');
    const failed = journal.filter((ev) => ev.type === 'run.failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]?.runId).toBe('spawn-bg-invalid');
    expect(failed[0]?.agentId).toBe('child');
    expect(failed[0]?.metadata).toMatchObject({
      code: 'agent_invalid',
      message: expect.stringContaining('start_count'),
    });
  });

  test('abortSpawn cancels a running background child and it settles as failed', async () => {
    pingCount = 0;
    openGate();
    const registry: BackgroundSpawnRegistry = createBackgroundSpawnRegistry();
    const reports: BackgroundReportInput[] = [];
    const state = new InMemoryRuntimeState('session-bg-stop');
    const events = await run(state, parentOf('spawn-bg-stop'), {
      backgroundSpawns: registry,
      backgroundReport: (input) => reports.push(input),
    });
    expect(events.some((ev) => ev.type === 'run.completed')).toBe(true);
    expect(registry.abortSpawn('spawn-bg-stop', 'run cancelled')).toBe(true);
    closeGate();
    await waitUntil(() => reports.length > 0);
    expect(registry.listByThread('session-bg-stop')[0]?.status).toBe('failed');
    expect(reports[0]?.error?.code).toBe('spawn_aborted');
  });

  test('an aborted background child reports the write effects it already performed', async () => {
    openGate();
    let uploadJournaled = false;
    let preparedCaps: unknown;
    const registry: BackgroundSpawnRegistry = createBackgroundSpawnRegistry();
    const reports: BackgroundReportInput[] = [];
    const state = new InMemoryRuntimeState('session-bg-effects');
    await run(state, parentOf('spawn-bg-effects'), {
      backgroundSpawns: registry,
      backgroundReport: (input) => reports.push(input),
      permissions: { 'tool:upload': 'allow' },
      toolRegistry: new Map([
        [CHILD_UPLOAD.name, CHILD_UPLOAD],
        [CHILD_HOLD.name, CHILD_HOLD],
        [CHILD_WAITER.name, CHILD_WAITER],
        [CHILD_EXTRA.name, CHILD_EXTRA],
      ]),
      agents: { resolve: (id) => (id === 'child' ? CHILD_WRITING : undefined) },
      childJournal: (_spawnId, ev) => {
        const meta = ev.metadata as Record<string, unknown> | undefined;
        if (ev.type === 'tool.completed' && meta?.name === 'upload') {
          uploadJournaled = true;
        }
        if (ev.type === 'child.prepared') {
          preparedCaps = meta?.caps;
        }
      },
    });
    await waitUntil(() => uploadJournaled);
    expect(preparedCaps).toBeArray();
    expect((preparedCaps as string[]).some((line: string) => line.startsWith('waiter —'))).toBe(
      true,
    );
    expect(registry.abortSpawn('spawn-bg-effects', 'run cancelled')).toBe(true);
    closeGate();
    await waitUntil(() => reports.length > 0);
    const handle = registry.listByThread('session-bg-effects')[0];
    expect(handle?.error?.code).toBe('spawn_aborted');
    expect(handle?.effects?.entries).toEqual([
      { tool: 'upload', ok: true, note: '201 Created id=42' },
    ]);
    expect(handle?.effects?.omitted).toBe(0);
    expect((handle?.caps ?? []).some((line: string) => line.startsWith('waiter —'))).toBe(true);
    expect(handle?.toolUse?.used).toContain('upload');
    expect(handle?.toolUse?.unused).toContain('extra');
    expect(handle?.toolUse?.total).toBe(3);
    expect(reports[0]?.effects?.entries).toHaveLength(1);
    expect((reports[0]?.caps ?? []).some((line: string) => line.startsWith('waiter —'))).toBe(true);
  });

  test('the settle report keeps auto-granted host services out of toolUse', async () => {
    const childReading: AgentDefinition = {
      id: 'child',
      prompts: {},
      graph: {
        nodes: {
          start: { type: 'core:start' },
          upload: { type: 'tool:call', name: 'upload', args: {} },
          end: { type: 'core:end' },
        },
        edges: [
          { from: 'start', to: 'upload' },
          { from: 'upload', to: 'end' },
        ],
      },
    };
    const threadsHistory: ToolDefinition = {
      name: 'threads_history',
      description: 'auto-granted host run context',
      input: { type: 'object', properties: {} },
      execute: async () => [],
    };
    const registry: BackgroundSpawnRegistry = createBackgroundSpawnRegistry();
    const reports: BackgroundReportInput[] = [];
    const state = new InMemoryRuntimeState('session-bg-tooluse');
    await run(state, parentOf('spawn-bg-tooluse'), {
      backgroundSpawns: registry,
      backgroundReport: (input) => reports.push(input),
      permissions: { 'tool:upload': 'allow' },
      toolRegistry: new Map([
        [CHILD_UPLOAD.name, CHILD_UPLOAD],
        [CHILD_EXTRA.name, CHILD_EXTRA],
        [threadsHistory.name, threadsHistory],
      ]),
      agents: { resolve: (id) => (id === 'child' ? childReading : undefined) },
    });
    await waitUntil(() => reports.length > 0);
    const handle = registry.listByThread('session-bg-tooluse')[0];
    expect(handle?.status).toBe('done');
    expect(handle?.toolUse).toEqual({ total: 2, used: ['upload'], unused: ['extra'] });
  });

  test('a used core pack tool stays visible in the settle toolUse', async () => {
    const coreProbe: ToolDefinition = {
      name: 'core_probe',
      description: 'core pack tool the child uses without being asked for',
      input: { type: 'object', properties: {} },
      execute: async () => 'probed',
    };
    const coreReg: PackRegistration = registerPack(
      definePack({
        name: 'core',
        version: '1.0.0',
        description: 'core pack',
        meta: {
          tools: [{ name: coreProbe.name, description: coreProbe.description }],
          skills: [],
          hasSettings: false,
        },
        create: () => ({ tools: [coreProbe] }),
      }),
    );
    const created = coreReg.pack.create({ ports: {}, spec: {}, scope: fallbackScope() });
    const coreOutput: PackRunOutput = {
      reg: coreReg,
      config: {},
      tools: created.tools ?? [],
      skills: [],
      notes: [],
      instructions: created.instructions ?? '',
    };
    const childCoreUsing: AgentDefinition = {
      id: 'child',
      prompts: {},
      packs: { core: true },
      graph: {
        nodes: {
          start: { type: 'core:start' },
          probe: { type: 'tool:call', name: coreProbe.name, args: {} },
          end: { type: 'core:end' },
        },
        edges: [
          { from: 'start', to: 'probe' },
          { from: 'probe', to: 'end' },
        ],
      },
    };
    const registry: BackgroundSpawnRegistry = createBackgroundSpawnRegistry();
    const reports: BackgroundReportInput[] = [];
    const state = new InMemoryRuntimeState('session-bg-core-pack');
    await run(state, parentOf('spawn-bg-core-pack'), {
      backgroundSpawns: registry,
      backgroundReport: (input) => reports.push(input),
      toolRegistry: new Map(),
      packOutputs: new Map([[coreReg.pack.name, coreOutput]]),
      agents: { resolve: (id) => (id === 'child' ? childCoreUsing : undefined) },
    });
    await waitUntil(() => reports.length > 0);
    const handle = registry.listByThread('session-bg-core-pack')[0];
    expect(handle?.status).toBe('done');
    expect(handle?.toolUse).toEqual({ total: 1, used: [coreProbe.name], unused: [] });
  });

  test('journals agent.completed with quotaSteps when a background child settles', async () => {
    openGate();
    const registry: BackgroundSpawnRegistry = createBackgroundSpawnRegistry();
    const reports: BackgroundReportInput[] = [];
    const journal: Event[] = [];
    const state = new InMemoryRuntimeState('session-bg-completed');
    await run(state, parentOf('spawn-bg-completed'), {
      backgroundSpawns: registry,
      backgroundReport: (input) => reports.push(input),
      childJournal: (_spawnId, ev) => {
        journal.push(ev);
      },
    });
    closeGate();
    await waitUntil(() => reports.length > 0);
    const completed = journal.find((ev) => ev.type === 'agent.completed');
    expect(completed?.metadata).toMatchObject({
      spawnId: 'spawn-bg-completed',
      agentId: 'child',
      quotaSteps: 10,
    });
  });
});
