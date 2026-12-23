import { describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import { definePack, type PackRegistration, registerPack } from 'harnesys';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { ModePresetRecord } from '../../domain/mode-presets/mode-preset.ts';
import { createOrgToolInvoker } from './org-runtime-tools.ts';

class NullLogger extends Logger {
  override child(): NullLogger {
    return this;
  }
  override debug(): void {}
  override info(): void {}
  override warn(): void {}
  override error(): void {}
}

const NOW = '2026-01-01T00:00:00.000Z';
const ORG = 'org-1';

function tool(name: string, operations?: string[]) {
  return {
    name,
    description: name,
    input: { type: 'object', properties: {} },
    ...(operations === undefined ? {} : { operations }),
    execute: () => ({ tool: name }),
  };
}

function makePack(
  name: string,
  toolNames: string[],
  operations?: Record<string, string[]>,
): PackRegistration {
  const registration: PackRegistration = registerPack(
    definePack({
      name,
      version: '1.0.0',
      description: `${name} pack`,
      meta: {
        tools: toolNames.map((toolName) => ({ name: toolName, description: toolName })),
        skills: [],
        hasSettings: false,
      },
      create: () => ({
        tools: toolNames.map((toolName) => tool(toolName, operations?.[toolName])),
      }),
    }),
  );
  return registration;
}

function agentRecord(overrides: Partial<AgentRecord> = {}): AgentRecord {
  return {
    id: 'agent-1',
    orgId: ORG,
    name: 'Lead',
    role: 'lead',
    instructions: '',
    budgetUsdDaily: null,
    level: 'top',
    parentId: null,
    departmentId: null,
    ownerActorId: null,
    executionProfileId: null,
    status: 'active',
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    defaultModeId: 'belt',
    config: {
      capabilities: { demo: true, shell: false },
      tools: ['demo_echo', 'demo_ask', 'demo_blocked'],
    },
    hooks: [],
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

const beltMode: ModePresetRecord = {
  orgId: ORG,
  id: 'belt',
  name: 'Belt',
  description: 'restricted mode',
  instructions: '',
  skills: [],
  tools: ['demo_echo', 'demo_ask'],
  packs: { demo: true },
  permissions: {},
  builtin: false,
  installedByDefault: false,
  createdAt: NOW,
  updatedAt: NOW,
};

function makeInvoker(agent: AgentRecord) {
  const demoRegistration = makePack('demo', ['demo_echo', 'demo_ask', 'demo_blocked'], {
    demo_ask: ['network'],
  });
  const shellRegistration = makePack('shell', ['shell'], { shell: ['process'] });
  const plugin = {
    makeRegistry: () => new Map(),
    skills: new Map(),
    baseTools: [],
    view: {
      roster: () => [],
      resolvePluginAgent: () => undefined,
      hooksFor: () => [],
      binDirsFor: () => [],
    },
    makeLoadSkill: () => [],
    listMcp: async () => [],
    applyMcp: async () => {},
    close: async () => {},
  };
  return createOrgToolInvoker({
    deps: {
      orgId: ORG,
      layout: { ensureOrgDir: () => {}, orgDir: () => '/tmp/workflow-tools-test' },
      machineConfig: { get: () => ({ id: 'host-1' }) },
      logger: new NullLogger(),
      agents: {
        findById: async (_orgId: string, id: string) => (id === agent.id ? agent : undefined),
      },
      modes: {
        findById: async (_orgId: string, id: string) => (id === beltMode.id ? beltMode : undefined),
      },
      threads: { findById: async () => undefined },
    } as never,
    plugin: plugin as never,
    packRegistrations: [demoRegistration, shellRegistration],
  });
}

function call(
  name: string,
  overrides: {
    actor?: { kind: string; id: string; agentId?: string };
    input?: Record<string, unknown>;
  } = {},
) {
  return {
    orgId: ORG,
    runId: 'run-1',
    stepPathKey: 'root/tool:step',
    attempt: 1,
    name,
    input: overrides.input ?? {},
    timeoutMs: 1000,
    actor: overrides.actor ?? { kind: 'agent', id: 'actor-agent-1', agentId: 'agent-1' },
  };
}

describe('workflow tool step initiator scope', () => {
  test('runs a tool granted to the initiator and enforces packs/mode/permissions', async () => {
    const invoke = makeInvoker(agentRecord());

    const allowed = await invoke(call('demo_echo'));
    expect(allowed).toEqual({ status: 'ok', output: { tool: 'demo_echo' } });

    const deniedByPack = await invoke(call('shell'));
    expect(deniedByPack).toMatchObject({
      status: 'failed',
      details: {
        code: 'tool_not_found',
        available: ['demo_ask', 'demo_echo'],
        availableTotal: 2,
      },
    });

    const deniedByMode = await invoke(call('demo_blocked'));
    expect(deniedByMode).toMatchObject({
      status: 'failed',
      details: { code: 'tool_not_found', available: ['demo_ask', 'demo_echo'] },
    });

    const needsApproval = await invoke(call('demo_ask'));
    expect(needsApproval).toMatchObject({
      status: 'failed',
      details: { code: 'permission_denied', tool: 'demo_ask' },
    });
  });

  test('rejects non-agent initiators', async () => {
    const invoke = makeInvoker(agentRecord());
    const outcome = await invoke(
      call('demo_echo', { actor: { kind: 'user', id: 'actor-user-1' } }),
    );
    expect(outcome).toMatchObject({
      status: 'failed',
      details: { code: 'permission_denied' },
    });
  });
});
