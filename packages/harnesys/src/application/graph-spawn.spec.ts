import { describe, expect, test } from 'bun:test';
import { APICallError } from 'ai';
import { SPAWN_ITEM_LIMIT } from '../constants.ts';
import type { AgentDefinition } from '../domain/agent-definition.ts';
import type { PackRegistration } from '../domain/pack.ts';
import { definePack, registerPack } from '../domain/pack.ts';
import type { Event, Snapshot } from '../domain/snapshot.ts';
import type { AgentsResolve } from '../ports/create-runtime.ts';
import type { DelegatedAccess, DelegatedAccessRequest } from '../ports/delegated-access.ts';
import type { FileAccessPolicy } from '../ports/file-access.ts';
import { PermissionGrantsPort } from '../ports/permission-grants-port.ts';
import type { RuntimePromptInfo } from '../ports/runtime-prompt.ts';
import type { RuntimeState } from '../ports/runtime-state.ts';
import type { SkillRegistry } from '../ports/skills.ts';
import type { ToolDefinition } from '../ports/tools.ts';
import type { GraphOpts } from './graph.ts';
import {
  type BackgroundReportInput,
  executeSpawn,
  prepareSpawn,
  type SpawnNodeSpec,
} from './graph-spawn.ts';
import { fallbackScope, type PackRunOutput } from './packs/pack-run.ts';
import { createBackgroundSpawnRegistry } from './run-engine.ts';

const CHILD: AgentDefinition = {
  id: 'child',
  prompts: {},
  graph: {
    nodes: { start: { type: 'core:start' }, end: { type: 'core:end' } },
    edges: [{ from: 'start', to: 'end' }],
  },
};

const PARENT: AgentDefinition = {
  id: 'parent',
  prompts: {},
  graph: {
    nodes: { start: { type: 'core:start' }, end: { type: 'core:end' } },
    edges: [{ from: 'start', to: 'end' }],
  },
};

const READER: AgentDefinition = {
  ...CHILD,
  id: 'reader',
  permissions: {
    'tool:write_file': 'allow',
    'tool:shell': 'allow',
    'tool:fetch': 'allow',
    'tool:agents_spawn': 'allow',
  },
};

const READER_AGENTS: AgentsResolve = {
  resolve: (id) => (id === READER.id ? READER : undefined),
  list: () => [{ id: READER.id, name: READER.id }],
};

function snapshot(status: string, state: Record<string, unknown> = {}): Snapshot {
  return {
    sessionId: 'session-1',
    runId: 'run-1',
    definitionHash: 'def',
    planHash: 'plan',
    sequence: 1,
    status,
    runtimeVersion: '1',
    initialInput: null,
    state,
    cursor: { nodes: {} },
  };
}

function fakeState(load: () => Snapshot | null): RuntimeState {
  return {
    sessionId: 'session-1',
    load,
    commit: async () => {},
    child: () => fakeState(load),
  };
}

async function waitUntil(predicate: () => boolean, attempts = 200): Promise<void> {
  for (let i = 0; i < attempts; i += 1) {
    if (predicate()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error('condition was not met in time');
}

class FixedGrants extends PermissionGrantsPort {
  override async granted(): Promise<boolean> {
    return true;
  }
}

const AGENTS: AgentsResolve = {
  resolve: (id) => (id === CHILD.id ? CHILD : undefined),
  list: () => [{ id: CHILD.id, name: CHILD.id }],
};

const BROKEN: AgentDefinition = {
  id: 'broken',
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

const MIXED_AGENTS: AgentsResolve = {
  resolve: (id) => {
    if (id === BROKEN.id) {
      return BROKEN;
    }
    return id === CHILD.id ? CHILD : undefined;
  },
  list: () => [
    { id: CHILD.id, name: CHILD.id },
    { id: BROKEN.id, name: BROKEN.id },
  ],
};

interface SpawnHarness {
  parent: GraphOpts;
  reports: BackgroundReportInput[];
  settled: (count: number) => Promise<BackgroundReportInput[]>;
}

function parentOpts(
  state: RuntimeState,
  signal?: AbortSignal,
  agents: AgentsResolve = AGENTS,
): GraphOpts {
  return {
    agent: PARENT,
    input: null,
    state,
    models: [],
    toolRegistry: new Map(),
    plan: { nodes: {}, edgesByFrom: new Map(), order: [] },
    toolMessages: 'barrier',
    agents,
    backgroundSpawns: createBackgroundSpawnRegistry(),
    backgroundReport: () => {},
    ...(signal !== undefined ? { signal } : {}),
  };
}

function wiredOpts(overrides: Partial<GraphOpts> = {}): SpawnHarness {
  const reports: BackgroundReportInput[] = [];
  const base = parentOpts(fakeState(() => snapshot('completed')));
  const parent: GraphOpts = {
    ...base,
    ...overrides,
    backgroundReport: (input) => {
      reports.push(input);
    },
  };
  return {
    parent,
    reports,
    settled: async (count) => {
      await waitUntil(() => reports.length >= count);
      return reports;
    },
  };
}

function node(overrides: Partial<SpawnNodeSpec> = {}): SpawnNodeSpec {
  return {
    type: 'control:spawn',
    calls: '$state.spawns',
    ...overrides,
  };
}

const SLOTS = { input: null, state: {}, output: null, resume: null };

function startedCounter(): {
  state: { started: number };
  runner: (opts: GraphOpts) => AsyncIterable<Event>;
} {
  const state = { started: 0 };
  return {
    state,
    runner: async function* run() {
      state.started += 1;
      yield childEvent();
    },
  };
}

function childEvent(): Event {
  return {
    eventId: 'event-1',
    type: 'child.progress',
    timestamp: Date.now(),
    sessionId: 'session-1',
    runId: 'run-1',
    agentId: CHILD.id,
    sequence: 1,
  };
}

interface SpawnCallSeed {
  agentId: string;
  input: unknown;
  budget?: { maxSteps?: number };
}

function calls(count: number): SpawnCallSeed[] {
  return Array.from({ length: count }, (_, i) => ({
    agentId: CHILD.id,
    input: `task ${i}`,
    budget: { maxSteps: 10 },
  }));
}

function captureRunner(captured: GraphOpts[]): (opts: GraphOpts) => AsyncIterable<Event> {
  return async function* run(opts) {
    captured.push(opts);
    yield childEvent();
  };
}

describe('prepareSpawn', () => {
  test('caps the number of children at the item limit', () => {
    const { parent } = wiredOpts();
    expect(() =>
      prepareSpawn(node(), parent, { ...SLOTS, state: { spawns: calls(SPAWN_ITEM_LIMIT + 1) } }),
    ).toThrow(/spawn calls exceed limit/);
  });

  test('rejects a spawn in a headless child run', () => {
    const { parent } = wiredOpts({ headless: true });
    expect(() => prepareSpawn(node(), parent, { ...SLOTS, state: { spawns: calls(1) } })).toThrow(
      /spawn is not allowed in a headless child run/,
    );
  });

  test('rejects token and deadline limits in a spawn budget', () => {
    const { parent } = wiredOpts();
    const spawn = (budget: Record<string, number>) =>
      prepareSpawn(node(), parent, {
        ...SLOTS,
        state: { spawns: [{ agentId: CHILD.id, input: 'task', budget }] },
      });
    expect(() => spawn({ maxSteps: 10, maxTokens: 200000 })).toThrow(/budget\.maxTokens/);
    expect(() => spawn({ maxSteps: 10, deadlineMs: 60000 })).toThrow(/budget\.deadlineMs/);
    expect(() => spawn({ maxTokens: 200000 })).toThrow(/budget\.maxTokens/);
  });

  test('rejects a spawn budget policy instead of silently ignoring it', () => {
    const { parent } = wiredOpts();
    expect(() =>
      prepareSpawn(node(), parent, {
        ...SLOTS,
        state: {
          spawns: [
            {
              agentId: CHILD.id,
              input: 'task',
              budget: { maxSteps: 10, policy: 'ask' },
            },
          ],
        },
      }),
    ).toThrow(/budget\.policy is not allowed/);
  });

  test('keeps user-configured definition limits while overriding maxSteps per call', () => {
    const limited: AgentDefinition = {
      ...CHILD,
      budget: { maxSteps: 60, maxTokens: 500000, policy: 'error' },
    };
    const { parent } = wiredOpts({
      agents: {
        resolve: (id) => (id === limited.id ? limited : undefined),
        list: () => [{ id: limited.id, name: limited.id }],
      },
    });
    const prepared = prepareSpawn(node(), parent, {
      ...SLOTS,
      state: { spawns: [{ agentId: CHILD.id, input: 'task', budget: { maxSteps: 12 } }] },
    });
    expect(prepared.targets[0]?.quota).toEqual({
      maxSteps: 12,
      maxTokens: 500000,
      policy: 'error',
    });
  });

  test('denies a placed run without background report wiring', () => {
    const state = fakeState(() => snapshot('completed'));
    const parent: GraphOpts = {
      ...parentOpts(state),
      backgroundReport: undefined,
      backgroundSpawns: undefined,
    };
    let thrown: unknown;
    try {
      prepareSpawn(node(), parent, { ...SLOTS, state: { spawns: calls(1) } });
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as { code?: string }).code).toBe('spawn_unavailable_placed');
    expect((thrown as Error).message).toContain('fleet worker');
  });

  test('respawns calls whose ids are already attempted with fresh spawn ids', () => {
    const { parent } = wiredOpts();
    const attempted = ['spawn-1', 'spawn-2'];
    const seeds: SpawnCallSeed[] = [
      { agentId: CHILD.id, input: 'a', budget: { maxSteps: 10 } },
      { agentId: CHILD.id, input: 'b', budget: { maxSteps: 10 } },
      { agentId: CHILD.id, input: 'c', budget: { maxSteps: 10 } },
    ];
    const raw = seeds.map((seed, idx) => ({ ...seed, spawnId: `spawn-${idx + 1}` }));
    const prepared = prepareSpawn(node(), parent, { ...SLOTS, state: { spawns: raw } }, attempted);
    expect(prepared.targets).toHaveLength(3);
    const ids = prepared.targets.map((t) => t.spawnId);
    expect(ids[0]).not.toBe('spawn-1');
    expect(ids[1]).not.toBe('spawn-2');
    expect(ids[2]).toBe('spawn-3');
    expect(new Set(ids).size).toBe(3);
  });

  test('keeps tool-assigned spawn ids on the first execution', () => {
    const { parent } = wiredOpts();
    const raw = [
      { agentId: CHILD.id, input: 'a', budget: { maxSteps: 10 }, spawnId: 'spawn-a' },
      { agentId: CHILD.id, input: 'b', budget: { maxSteps: 10 } },
    ];
    const prepared = prepareSpawn(node(), parent, { ...SLOTS, state: { spawns: raw } }, []);
    expect(prepared.targets[0]?.spawnId).toBe('spawn-a');
    expect(prepared.targets[1]?.spawnId).toBeDefined();
    expect(prepared.targets.every((t) => t.call.spawnId === t.spawnId)).toBe(true);
  });

  test('denies subagents of other agents without listing them in available targets', () => {
    const own = { ...CHILD, id: 'own-child' };
    const foreign = { ...CHILD, id: 'foreign-child' };
    const agents: AgentsResolve = {
      resolve: (id) => {
        if (id === CHILD.id) {
          return CHILD;
        }
        if (id === own.id) {
          return own;
        }
        return id === foreign.id ? foreign : undefined;
      },
      list: () => [
        { id: CHILD.id, name: 'Top Agent', parentId: null },
        { id: own.id, name: 'Own Child', parentId: PARENT.id },
        { id: foreign.id, name: 'Foreign Child', parentId: 'other-parent' },
      ],
    };
    const { parent } = wiredOpts({ agents });
    const prepared = prepareSpawn(node(), parent, {
      ...SLOTS,
      state: {
        spawns: [
          { agentId: foreign.id, input: 'x', budget: { maxSteps: 10 } },
          { agentId: own.id, input: 'y', budget: { maxSteps: 10 } },
        ],
      },
    });
    expect(prepared.targets.map((target) => target.def.id)).toEqual([own.id]);
    expect(prepared.denied).toHaveLength(1);
    const message = prepared.denied[0]?.error.message ?? '';
    expect(message).toContain('Top Agent');
    expect(message).toContain('Own Child');
    expect(message).not.toContain('Foreign Child');
  });
});

describe('executeSpawn background mode', () => {
  test('every target starts in the background and the node returns immediately', async () => {
    const { parent, settled } = wiredOpts();
    const probe = startedCounter();
    const prepared = prepareSpawn(node(), parent, { ...SLOTS, state: { spawns: calls(6) } });
    const outcome = await executeSpawn(prepared, parent, probe.runner);
    expect(outcome.background).toHaveLength(6);
    expect(outcome.background.every((h) => h.status === 'running')).toBe(true);
    const reports = await settled(6);
    expect(reports).toHaveLength(6);
    expect(reports.every((r) => r.parentAgentId === 'parent')).toBe(true);
  });

  test('denies unknown targets without starting them', async () => {
    const { parent, reports } = wiredOpts();
    const probe = startedCounter();
    const prepared = prepareSpawn(node(), parent, {
      ...SLOTS,
      state: { spawns: [{ agentId: 'ghost', input: 'x', budget: { maxSteps: 10 } }] },
    });
    expect(prepared.denied).toHaveLength(1);
    expect(prepared.denied[0]?.error.code).toBe('spawn_target_missing');
    expect(prepared.targets).toHaveLength(0);
    await executeSpawn(prepared, parent, probe.runner);
    expect(probe.state.started).toBe(0);
    expect(reports).toHaveLength(0);
  });

  test('throws spawn_unavailable_placed without report wiring', async () => {
    const state = fakeState(() => snapshot('completed'));
    const parent: GraphOpts = {
      ...parentOpts(state),
      backgroundReport: undefined,
      backgroundSpawns: undefined,
    };
    const { parent: wired } = wiredOpts();
    const prepared = prepareSpawn(node(), wired, { ...SLOTS, state: { spawns: calls(1) } });
    await expect(executeSpawn(prepared, parent, captureRunner([]))).rejects.toThrow(
      /spawn_unavailable_placed|background delegation requires thread-run report wiring/,
    );
  });
});

describe('executeSpawn child isolation', () => {
  test('reports an invalid child definition without killing healthy children', async () => {
    const { parent, settled } = wiredOpts({ agents: MIXED_AGENTS });
    const probe = startedCounter();
    const prepared = prepareSpawn(node(), parent, {
      ...SLOTS,
      state: {
        spawns: [
          { agentId: BROKEN.id, input: 'broken', budget: { maxSteps: 10 } },
          { agentId: CHILD.id, input: 'fine', budget: { maxSteps: 10 } },
        ],
      },
    });
    await executeSpawn(prepared, parent, probe.runner);
    const reports = await settled(2);
    const broken = reports.find((r) => r.agentId === BROKEN.id);
    expect(broken?.error?.code).toBe('agent_invalid');
    expect(broken?.output).toBeNull();
    const healthy = reports.find((r) => r.agentId === CHILD.id);
    expect(healthy?.error).toBeUndefined();
  });

  test('maps a provider failure in the child to a provider error', async () => {
    const { parent, settled } = wiredOpts();
    const prepared = prepareSpawn(node(), parent, { ...SLOTS, state: { spawns: calls(1) } });
    const failing = failingRunner(
      new APICallError({
        message: 'Provider returned error',
        url: 'https://openrouter.ai/api/v1/chat/completions',
        requestBodyValues: {},
        statusCode: 429,
        responseHeaders: {},
        responseBody: JSON.stringify({
          error: {
            message: 'Provider returned error',
            code: 429,
            metadata: { provider_name: 'Poolside', raw: 'rate-limited upstream' },
          },
        }),
        isRetryable: true,
      }),
    );
    await executeSpawn(prepared, parent, failing);
    const reports = await settled(1);
    expect(reports[0]?.error?.code).toBe('provider_rate_limited');
    expect(reports[0]?.error?.message).toContain('Provider error');
    expect(reports[0]?.error?.message).toContain('429');
  });

  test('keeps the plain error code for a non-provider child failure', async () => {
    const { parent, settled } = wiredOpts();
    const prepared = prepareSpawn(node(), parent, { ...SLOTS, state: { spawns: calls(1) } });
    const failing = failingRunner(
      Object.assign(new Error('tool exploded'), { code: 'tool_failed' }),
    );
    await executeSpawn(prepared, parent, failing);
    const reports = await settled(1);
    expect(reports[0]?.error?.code).toBe('tool_failed');
    expect(reports[0]?.error?.message).toBe('tool exploded');
  });
});

describe('spawn permissions', () => {
  test('a grant is capped by the parent gate', async () => {
    const { parent } = wiredOpts();
    const prepared = prepareSpawn(node(), parent, {
      ...SLOTS,
      state: {
        spawns: [
          {
            agentId: CHILD.id,
            input: 'task',
            budget: { maxSteps: 10 },
            permissions: { 'tool:write_file': 'allow' },
          },
        ],
      },
    });
    const captured: GraphOpts[] = [];
    await executeSpawn(prepared, parent, captureRunner(captured));
    await waitUntil(() => captured.length === 1);
    expect(captured[0]?.permissions?.['tool:write_file']).toBe('ask');
  });

  test('a grant applies up to the parent allow gate', async () => {
    const { parent } = wiredOpts({
      permissions: { 'tool:write_file': 'allow', 'tool:shell': 'ask' },
    });
    const prepared = prepareSpawn(node(), parent, {
      ...SLOTS,
      state: {
        spawns: [
          {
            agentId: CHILD.id,
            input: 'task',
            budget: { maxSteps: 10 },
            permissions: { 'tool:write_file': 'allow' },
          },
        ],
      },
    });
    const captured: GraphOpts[] = [];
    await executeSpawn(prepared, parent, captureRunner(captured));
    await waitUntil(() => captured.length === 1);
    expect(captured[0]?.permissions?.['tool:write_file']).toBe('allow');
    expect(captured[0]?.permissions?.['tool:shell']).toBe('ask');
  });

  test('keeps a parent deny even with an allow grant', async () => {
    const { parent } = wiredOpts({ permissions: { 'tool:write_file': 'deny' } });
    const prepared = prepareSpawn(node(), parent, {
      ...SLOTS,
      state: {
        spawns: [
          {
            agentId: CHILD.id,
            input: 'task',
            budget: { maxSteps: 10 },
            permissions: { 'tool:write_file': 'allow' },
          },
        ],
      },
    });
    const captured: GraphOpts[] = [];
    await executeSpawn(prepared, parent, captureRunner(captured));
    await waitUntil(() => captured.length === 1);
    expect(captured[0]?.permissions?.['tool:write_file']).toBe('deny');
  });

  test('a child inherits the parent gates without a grant', async () => {
    const { parent } = wiredOpts({
      permissions: { 'tool:shell': 'allow', 'tool:write_file': 'deny' },
    });
    const prepared = prepareSpawn(node(), parent, {
      ...SLOTS,
      state: { spawns: [{ agentId: CHILD.id, input: 'task', budget: { maxSteps: 10 } }] },
    });
    const captured: GraphOpts[] = [];
    await executeSpawn(prepared, parent, captureRunner(captured));
    await waitUntil(() => captured.length === 1);
    expect(captured[0]?.permissions?.['tool:shell']).toBe('allow');
    expect(captured[0]?.permissions?.['tool:write_file']).toBe('deny');
  });

  test('a child receives the parent durable permission grants', async () => {
    const grants = new FixedGrants();
    const { parent } = wiredOpts({ permissionGrants: grants });
    const prepared = prepareSpawn(node(), parent, {
      ...SLOTS,
      state: { spawns: [{ agentId: CHILD.id, input: 'task', budget: { maxSteps: 10 } }] },
    });
    const captured: GraphOpts[] = [];
    await executeSpawn(prepared, parent, captureRunner(captured));
    await waitUntil(() => captured.length === 1);
    expect(captured[0]?.permissionGrants).toBe(grants);
  });

  test('a parent deny is inherited without a grant', async () => {
    const { parent } = wiredOpts({
      permissions: { 'tool:write_file': 'deny', 'tool:read_file': 'allow' },
    });
    const prepared = prepareSpawn(node(), parent, {
      ...SLOTS,
      state: { spawns: [{ agentId: CHILD.id, input: 'task', budget: { maxSteps: 10 } }] },
    });
    const captured: GraphOpts[] = [];
    await executeSpawn(prepared, parent, captureRunner(captured));
    await waitUntil(() => captured.length === 1);
    expect(captured[0]?.permissions?.['tool:write_file']).toBe('deny');
    expect(captured[0]?.permissions?.['tool:read_file']).toBe('allow');
  });

  test('a child def inherits the parent policy map with tool keys', async () => {
    const { parent } = wiredOpts({
      permissions: {
        'tool:write_file': 'allow',
        'tool:shell': 'allow',
        'tool:fetch': 'allow',
        'tool:mcp': 'allow',
        'tool:agents_spawn': 'allow',
        'tool:read_file': 'allow',
      },
      agents: READER_AGENTS,
    });
    const prepared = prepareSpawn(node(), parent, {
      ...SLOTS,
      state: { spawns: [{ agentId: READER.id, input: 'task', budget: { maxSteps: 10 } }] },
    });
    const captured: GraphOpts[] = [];
    await executeSpawn(prepared, parent, captureRunner(captured));
    await waitUntil(() => captured.length === 1);
    expect(captured[0]?.permissions?.['tool:read_file']).toBe('allow');
    expect(captured[0]?.permissions?.['tool:write_file']).toBe('allow');
    expect(captured[0]?.permissions?.['fs.write']).toBeUndefined();
  });

  test('rejects an invalid gate value in a spawn call', () => {
    const { parent } = wiredOpts();
    expect(() =>
      prepareSpawn(node(), parent, {
        ...SLOTS,
        state: {
          spawns: [
            {
              agentId: CHILD.id,
              input: 'task',
              budget: { maxSteps: 10 },
              permissions: { 'tool:write_file': 'maybe' },
            },
          ],
        },
      }),
    ).toThrow(/calls\[0\]\.permissions\.tool:write_file must be allow\|ask\|deny/);
  });

  test('rejects legacy operation keys in a spawn call', () => {
    const { parent } = wiredOpts();
    expect(() =>
      prepareSpawn(node(), parent, {
        ...SLOTS,
        state: {
          spawns: [
            {
              agentId: CHILD.id,
              input: 'task',
              budget: { maxSteps: 10 },
              permissions: { 'fs.write': 'allow' },
            },
          ],
        },
      }),
    ).toThrow(/calls\[0\]\.permissions\.fs\.write must be a tool permission key/);
  });
});

describe('executeSpawn child result collection', () => {
  function budgetSnapshot(steps: number, messages: unknown[]): Snapshot {
    return {
      ...snapshot('budget_exceeded', { messages }),
      cursor: { nodes: {}, budget: { steps, tokens: 1200, startedAt: Date.now() - 5000 } },
    };
  }

  const budgetedCall = [{ agentId: CHILD.id, input: 'task', budget: { maxSteps: 6 } }];

  test('salvages a composed report from a budget-exceeded child', async () => {
    const report = { role: 'assistant', content: 'closing report' };
    const { parent, settled } = wiredOpts({
      state: fakeState(() => budgetSnapshot(7, [report])),
    });
    const prepared = prepareSpawn(node(), parent, { ...SLOTS, state: { spawns: budgetedCall } });
    await executeSpawn(prepared, parent, captureRunner([]));
    const reports = await settled(1);
    expect(reports[0]?.error?.code).toBe('budget_exceeded');
    expect(reports[0]?.output).toMatchObject(report);
    expect(reports[0]?.budget).toEqual({
      kind: 'steps',
      limit: 6,
      used: 7,
      closingStep: true,
    });
    expect(reports[0]?.usage).toEqual({ steps: 7, tokens: 1200 });
    expect(reports[0]?.quota).toEqual({ maxSteps: 6 });
  });

  test('keeps the budget failure visible when the child composed no report', async () => {
    const { parent, settled } = wiredOpts({
      state: fakeState(() => budgetSnapshot(7, [{ role: 'user', content: 'ok' }])),
    });
    const prepared = prepareSpawn(node(), parent, { ...SLOTS, state: { spawns: budgetedCall } });
    await executeSpawn(prepared, parent, captureRunner([]));
    const reports = await settled(1);
    expect(reports[0]?.error?.code).toBe('budget_exceeded');
    expect(reports[0]?.output).toBeNull();
  });
});

function toolOf(name: string, extra: Partial<ToolDefinition> = {}): ToolDefinition {
  return {
    name,
    description: `${name} tool`,
    input: { type: 'object', properties: {} },
    execute: () => 'done',
    ...extra,
  };
}

function packOf(name: string, tools: string[]): PackRegistration {
  return registerPack(
    definePack({
      name,
      version: '1.0.0',
      description: `${name} pack`,
      meta: {
        tools: tools.map((tool) => ({ name: tool, description: tool })),
        skills: [],
        hasSettings: false,
      },
      create: () => ({ tools: tools.map((tool) => toolOf(tool)) }),
    }),
  );
}

function packOutput(reg: PackRegistration): PackRunOutput {
  const created = reg.pack.create({ ports: reg.ports ?? {}, spec: {}, scope: fallbackScope() });
  return {
    reg,
    config: {},
    tools: created.tools ?? [],
    skills: created.skills ?? [],
    notes: [],
    instructions: created.instructions ?? '',
  };
}

function fakeSkills(docs: Record<string, string>): SkillRegistry {
  return {
    list: () => Object.entries(docs).map(([name, description]) => ({ name, description })),
    load: (name: string) => {
      const instructions = docs[name];
      if (instructions === undefined) {
        throw new Error(`unknown skill: ${name}`);
      }
      return { name, description: name, instructions, files: [] };
    },
    loadFile: (name: string) => {
      throw new Error(`no files for skill: ${name}`);
    },
    reload: () => {},
  };
}

describe('spawn capability allowlists', () => {
  test('an explicit child packs map is an exact allowlist in a no-universe run', async () => {
    const filesReg = packOf('files', ['read_file', 'write_file']);
    const shellReg = packOf('shell', ['shell', 'terminal_open', 'port_forward', 'remote_copy']);
    const child: AgentDefinition = {
      ...CHILD,
      packs: { files: { disabledTools: ['write_file'] } },
    };
    const agents: AgentsResolve = {
      resolve: (id) => (id === child.id ? child : undefined),
      list: () => [{ id: child.id, name: child.id }],
    };
    const { parent } = wiredOpts({
      agents,
      toolRegistry: new Map<string, ToolDefinition>([
        ['shell', toolOf('shell')],
        ['terminal_open', toolOf('terminal_open')],
        ['port_forward', toolOf('port_forward')],
        ['remote_copy', toolOf('remote_copy')],
        ['threads_history', toolOf('threads_history')],
        ['read_file', toolOf('read_file')],
        ['write_file', toolOf('write_file')],
      ]),
      packOutputs: new Map([
        [filesReg.pack.name, packOutput(filesReg)],
        [shellReg.pack.name, packOutput(shellReg)],
      ]),
    });
    const prepared = prepareSpawn(node(), parent, {
      ...SLOTS,
      state: { spawns: [{ agentId: child.id, input: 'task', budget: { maxSteps: 10 } }] },
    });
    const captured: GraphOpts[] = [];
    await executeSpawn(prepared, parent, captureRunner(captured));
    await waitUntil(() => captured.length === 1);
    const registry = captured[0]?.toolRegistry;
    expect(registry?.has('read_file')).toBe(true);
    expect(registry?.has('load_tools')).toBe(true);
    expect(registry?.has('write_file')).toBe(false);
    expect(registry?.has('shell')).toBe(false);
    expect(registry?.has('terminal_open')).toBe(false);
    expect(registry?.has('port_forward')).toBe(false);
    expect(registry?.has('remote_copy')).toBe(false);
    expect(registry?.has('threads_history')).toBe(false);
    expect(registry?.has('load_skill')).toBe(true);
    expect(registry?.has('Skill')).toBe(true);
    expect(registry?.has('skills_list')).toBe(true);
  });

  test('a core child in a no-universe run gets the core service trio', async () => {
    const coreReg = packOf('core', []);
    const filesReg = packOf('files', ['read_file']);
    const child: AgentDefinition = {
      ...CHILD,
      packs: { core: true, files: true },
      skills: ['guide-a'],
    };
    const agents: AgentsResolve = {
      resolve: (id) => (id === child.id ? child : undefined),
      list: () => [{ id: child.id, name: child.id }],
    };
    const { parent } = wiredOpts({
      agents,
      agent: { ...PARENT, skills: ['hidden'] },
      skills: fakeSkills({ 'guide-a': 'GUIDE A BODY', hidden: 'HIDDEN BODY' }),
      toolRegistry: new Map<string, ToolDefinition>([
        ['read_file', toolOf('read_file')],
        ['threads_history', toolOf('threads_history')],
      ]),
      packOutputs: new Map([
        [coreReg.pack.name, packOutput(coreReg)],
        [filesReg.pack.name, packOutput(filesReg)],
      ]),
    });
    const prepared = prepareSpawn(node(), parent, {
      ...SLOTS,
      state: { spawns: [{ agentId: child.id, input: 'task', budget: { maxSteps: 10 } }] },
    });
    const captured: GraphOpts[] = [];
    await executeSpawn(prepared, parent, captureRunner(captured));
    await waitUntil(() => captured.length === 1);
    const registry = captured[0]?.toolRegistry;
    expect(registry?.has('load_tools')).toBe(true);
    expect(registry?.has('load_skill')).toBe(true);
    expect(registry?.has('Skill')).toBe(true);
    expect(registry?.has('read_file')).toBe(true);
    expect(registry?.has('threads_history')).toBe(false);
    const load = registry?.get('load_skill');
    const allowed = await load?.execute({ name: 'guide-a' }, { cwd: '/', paths: { allow: [] } });
    expect(allowed).toMatchObject({ instructions: 'GUIDE A BODY', files: [] });
    const outside = await load?.execute({ name: 'hidden' }, { cwd: '/', paths: { allow: [] } });
    expect(outside).toMatchObject({ error: true, code: 'NOT_FOUND' });
  });
});

describe('spawn delegated access', () => {
  test('fails a workspace override when the host has no delegated access resolver', async () => {
    const { parent, settled } = wiredOpts();
    const prepared = prepareSpawn(node(), parent, {
      ...SLOTS,
      state: {
        spawns: [
          {
            agentId: CHILD.id,
            input: 'task',
            budget: { maxSteps: 10 },
            workspace: { kind: 'folder', path: '/tmp/child-workspace' },
          },
        ],
      },
    });
    await executeSpawn(prepared, parent, captureRunner([]));
    const reports = await settled(1);
    expect(reports[0]?.error?.code).toBe('spawn_access_unsupported');
  });

  test('reports a resolver source denial as a child error', async () => {
    const { parent, settled } = wiredOpts({
      delegatedAccessFor: async () => {
        throw Object.assign(new Error('requested spawn source "src-x" is not shared'), {
          code: 'spawn_sources_denied',
        });
      },
    });
    const prepared = prepareSpawn(node(), parent, {
      ...SLOTS,
      state: {
        spawns: [
          { agentId: CHILD.id, input: 'task', budget: { maxSteps: 10 }, sourceIds: ['src-x'] },
        ],
      },
    });
    await executeSpawn(prepared, parent, captureRunner([]));
    const reports = await settled(1);
    expect(reports[0]?.error?.code).toBe('spawn_sources_denied');
    expect(reports[0]?.error?.message).toContain('not shared');
  });

  test('passes workspace and source narrowing to the resolver and applies its access', async () => {
    const requests: DelegatedAccessRequest[] = [];
    const access: DelegatedAccess = {
      fileAccess: () => ({ decision: 'allow' }),
      paths: {
        cwd: '/child-root',
        threadDir: '/thread',
        allow: ['/thread/attachments', '/child-root'],
        write: ['/child-root'],
      },
      warnings: ['child source grant "src-z" clipped: the parent run does not share it'],
    };
    const { parent } = wiredOpts({
      delegatedAccessFor: async (request) => {
        requests.push(request);
        return access;
      },
    });
    const prepared = prepareSpawn(node(), parent, {
      ...SLOTS,
      state: {
        spawns: [
          {
            agentId: CHILD.id,
            input: 'task',
            budget: { maxSteps: 10 },
            workspace: { kind: 'folder', path: '/tmp/child-workspace' },
            sourceIds: ['src-a'],
            sourceLevels: { 'src-a': 'read' },
          },
        ],
      },
    });
    const captured: GraphOpts[] = [];
    await executeSpawn(prepared, parent, captureRunner(captured));
    await waitUntil(() => captured.length === 1);
    expect(requests[0]).toMatchObject({
      workspace: { kind: 'folder', path: '/tmp/child-workspace' },
      sourceIds: ['src-a'],
      sourceLevels: { 'src-a': 'read' },
    });
    expect(captured[0]?.paths).toBe(access.paths);
    expect(captured[0]?.fileAccess).toBe(access.fileAccess);
  });

  test('resolves a child record without overrides and clamps parent edit access', async () => {
    const requests: DelegatedAccessRequest[] = [];
    const parentFileAccess: FileAccessPolicy = () => ({ decision: 'allow' });
    const childReadOnlyAccess: FileAccessPolicy = (request) =>
      request.action === 'edit'
        ? { decision: 'deny', reason: 'shared source is read-only for this delegate' }
        : { decision: 'allow' };
    const parentPaths = { cwd: '/parent-root', threadDir: '/thread-dir' };
    const childRuntime: RuntimePromptInfo = {
      hostName: 'host',
      environment: 'host',
      primaryDirectory: '/child-root',
      primaryKind: 'source',
      threadDir: '/thread-dir',
      sharedSources: [],
    };
    const { parent } = wiredOpts({
      paths: parentPaths,
      fileAccess: parentFileAccess,
      delegatedAccessFor: async (request) => {
        requests.push(request);
        return { fileAccess: childReadOnlyAccess, runtime: childRuntime };
      },
    });
    const prepared = prepareSpawn(node(), parent, {
      ...SLOTS,
      state: { spawns: [{ agentId: CHILD.id, input: 'task', budget: { maxSteps: 10 } }] },
    });
    const captured: GraphOpts[] = [];
    await executeSpawn(prepared, parent, captureRunner(captured));
    await waitUntil(() => captured.length === 1);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.agent.id).toBe(CHILD.id);
    expect(requests[0]?.workspace).toBeUndefined();
    expect(requests[0]?.sourceIds).toBeUndefined();
    expect(requests[0]?.sourceLevels).toBeUndefined();
    expect(captured[0]?.fileAccess).toBe(childReadOnlyAccess);
    expect(captured[0]?.paths).toBe(parentPaths);
    expect(captured[0]?.runtime).toBe(childRuntime);
    const sharedFile = '/shared/src/file.txt';
    expect(parentFileAccess({ path: sharedFile, action: 'edit' }).decision).toBe('allow');
    expect(captured[0]?.fileAccess?.({ path: sharedFile, action: 'edit' }).decision).toBe('deny');
    expect(captured[0]?.fileAccess?.({ path: sharedFile, action: 'read' }).decision).toBe('allow');
  });

  test('settles a spawn with the resolver error when no overrides are supplied', async () => {
    const { parent, settled } = wiredOpts({
      delegatedAccessFor: async () => {
        throw Object.assign(new Error('child record cannot be resolved'), {
          code: 'spawn_sources_denied',
        });
      },
    });
    const prepared = prepareSpawn(node(), parent, {
      ...SLOTS,
      state: { spawns: [{ agentId: CHILD.id, input: 'task', budget: { maxSteps: 10 } }] },
    });
    const captured: GraphOpts[] = [];
    await executeSpawn(prepared, parent, captureRunner(captured));
    const reports = await settled(1);
    expect(reports[0]?.error?.code).toBe('spawn_sources_denied');
    expect(reports[0]?.error?.message).toContain('cannot be resolved');
    expect(captured).toHaveLength(0);
  });

  test('refreshes delegated file access after a delegated approval before resuming the child', async () => {
    const askPolicy: FileAccessPolicy = () => ({
      decision: 'ask',
      subject: { file: { path: '/outside/a.txt', action: 'read' } },
    });
    const allowPolicy: FileAccessPolicy = () => ({ decision: 'allow' });
    let resolves = 0;
    let asks = 0;
    let childSnapshot: Snapshot = snapshot('completed');
    const childState: RuntimeState = {
      sessionId: 'spawn-refresh',
      load: async () => childSnapshot,
      commit: async () => {},
      child: () => childState,
    };
    let attempts = 0;
    const seenAccess: FileAccessPolicy[] = [];
    const childRunner = (opts: GraphOpts): AsyncIterable<Event> => ({
      [Symbol.asyncIterator]() {
        let done = false;
        return {
          next: async (): Promise<IteratorResult<Event>> => {
            if (done) {
              return { done: true, value: undefined };
            }
            done = true;
            attempts += 1;
            if (opts.fileAccess !== undefined) {
              seenAccess.push(opts.fileAccess);
            }
            if (attempts === 1) {
              childSnapshot = {
                ...snapshot('needs_input'),
                runId: opts.runId ?? 'spawn-refresh',
                sessionId: opts.state.sessionId,
                cursor: {
                  nodes: {},
                  interrupt: {
                    interruptId: 'ask-1',
                    reason: 'allow read /outside/a.txt?',
                    resumeSchema: { type: 'object' },
                    nodeId: 'read',
                    source: 'permission',
                    tool: {
                      name: 'read_file',
                      input: { path: '/outside/a.txt' },
                      toolCallId: 'call-1',
                      subject: { file: { path: '/outside/a.txt', action: 'read' } },
                    },
                  },
                },
              };
            } else {
              childSnapshot = {
                ...snapshot('completed'),
                runId: opts.runId ?? 'spawn-refresh',
                sessionId: opts.state.sessionId,
              };
            }
            return { done: true, value: undefined };
          },
        };
      },
    });
    const parentState: RuntimeState = {
      sessionId: 'session-1',
      load: async () => snapshot('completed'),
      commit: async () => {},
      child: () => childState,
    };
    const { parent } = wiredOpts({
      state: parentState,
      delegatedAccessFor: async () => {
        resolves += 1;
        return { fileAccess: resolves === 1 ? askPolicy : allowPolicy };
      },
      delegatedApprovals: {
        ask: async () => {
          asks += 1;
          return { status: 'approved', scope: 'always' };
        },
      },
    });
    const prepared = prepareSpawn(node(), parent, {
      ...SLOTS,
      state: {
        spawns: [
          {
            agentId: CHILD.id,
            spawnId: 'spawn-refresh',
            input: 'task',
            budget: { maxSteps: 10 },
          },
        ],
      },
    });
    await executeSpawn(prepared, parent, childRunner);
    await waitUntil(() => attempts === 2);

    expect(asks).toBe(1);
    expect(resolves).toBe(2);
    expect(seenAccess).toEqual([askPolicy, allowPolicy]);
    expect(seenAccess[0]?.({ path: '/outside/a.txt', action: 'read' }).decision).toBe('ask');
    expect(seenAccess[1]?.({ path: '/outside/a.txt', action: 'read' }).decision).toBe('allow');
  });

  test('keeps parent access when the host has no resolver', async () => {
    const parentFileAccess: FileAccessPolicy = () => ({ decision: 'allow' });
    const parentPaths = { cwd: '/parent-root', threadDir: '/thread-dir' };
    const { parent } = wiredOpts({
      paths: parentPaths,
      fileAccess: parentFileAccess,
    });
    const prepared = prepareSpawn(node(), parent, {
      ...SLOTS,
      state: { spawns: [{ agentId: CHILD.id, input: 'task', budget: { maxSteps: 10 } }] },
    });
    const captured: GraphOpts[] = [];
    await executeSpawn(prepared, parent, captureRunner(captured));
    await waitUntil(() => captured.length === 1);
    expect(captured[0]?.fileAccess).toBe(parentFileAccess);
    expect(captured[0]?.paths).toBe(parentPaths);
  });
});

function failingRunner(error: unknown): (opts: GraphOpts) => AsyncIterable<Event> {
  return () => ({
    [Symbol.asyncIterator]: () => ({
      next: () => Promise.reject(error),
    }),
  });
}
