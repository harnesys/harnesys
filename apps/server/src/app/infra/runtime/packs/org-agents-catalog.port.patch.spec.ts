import { describe, expect, test } from 'bun:test';
import type { AgentCatalogPatch, CapabilityScope } from 'harnesys';
import { MemoryActorStore } from '../../../application/actors/actor-directory.fixture.ts';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../../domain/provider/llm-provider.port.ts';
import type { OrgAgentsCatalogLocalWrites } from './org-agents-catalog.port.ts';
import { OrgAgentsCatalogPort } from './org-agents-catalog.port.ts';

const NOW = '2026-01-01T00:00:00.000Z';

function agentRecord(parts: Partial<AgentRecord> = {}): AgentRecord {
  return {
    id: 'agent-top',
    orgId: 'org-1',
    name: 'LeadIntake',
    role: 'intake',
    instructions: 'old instructions',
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
    defaultModeId: null,
    config: {
      graphJson: {
        nodes: {
          think: { type: 'llm:generate', prompt: 'main', model: { provider: 'old', model: 'old' } },
        },
        edges: [],
        primary: 'think',
      },
    },
    hooks: [],
    createdAt: NOW,
    updatedAt: NOW,
    ...parts,
  };
}

function registry(rows: AgentRecord[], updated: AgentRecord[]): AgentRegistryPort {
  const port: Pick<AgentRegistryPort, 'findById' | 'findByName' | 'list' | 'update'> = {
    findById: async (_orgId, id) => rows.find((row) => row.id === id),
    findByName: async (_orgId, name) => rows.find((row) => row.name === name),
    list: async () => rows,
    update: async (_orgId, id, patch) => {
      const row = rows.find((item) => item.id === id);
      if (!row) {
        throw new Error(`agent ${id} not found`);
      }
      const next = { ...row, ...patch } as AgentRecord;
      updated.push(next);
      return next;
    },
  };
  return port as AgentRegistryPort;
}

function providers(): LlmProviderPort {
  const port: Pick<LlmProviderPort, 'findByName'> = {
    findByName: async (_orgId, name) =>
      name === 'openai' ? ({ id: 'prov-1', name } as never) : undefined,
  };
  return port as LlmProviderPort;
}

function models(): LlmModelPort {
  const port: Pick<LlmModelPort, 'findByProviderAndName'> = {
    findByProviderAndName: async (_orgId, providerId, name) =>
      providerId === 'prov-1' && name === 'gpt-5' ? ({ id: 'model-9', name } as never) : undefined,
  };
  return port as LlmModelPort;
}

function scope(): CapabilityScope {
  return {
    orgId: 'org-1',
    agentId: 'caller-1',
    hostId: 'host-1',
    sourceIds: [],
    threadId: 'thread-1',
  };
}

function writes(): OrgAgentsCatalogLocalWrites {
  return {
    kind: 'local',
    createAgent: () => Promise.reject(new Error('not used')),
    deleteAgent: () => Promise.reject(new Error('not used')),
    actors: new MemoryActorStore(),
    transactions: {
      runInTransaction: async (_orgId: string, work: () => Promise<unknown>) => await work(),
    } as never,
  };
}

describe('OrgAgentsCatalogPort.patch', () => {
  test('any agent can patch a top-level agent: model resolved, config merged, graph preserved', async () => {
    const updated: AgentRecord[] = [];
    const rows = [agentRecord({})];
    const reg = registry(rows, updated);
    const port = new OrgAgentsCatalogPort({
      orgId: 'org-1',
      agents: reg,
      providers: providers(),
      models: models(),
      writes: writes(),
    });
    const patch: AgentCatalogPatch = {
      instructions: 'step 3: pass sourceId',
      model: { provider: 'openai', model: 'gpt-5' },
      budget: { maxSteps: 42 },
      config: { color: '#ff0000' },
    };
    await port.patch(scope(), 'agent-top', patch);
    expect(updated).toHaveLength(1);
    expect(updated[0]?.instructions).toBe('step 3: pass sourceId');
    expect(updated[0]?.config.graphJson).toMatchObject({
      primary: 'think',
      nodes: {
        think: { model: { provider: 'openai', model: 'gpt-5' } },
      },
    });
    expect(updated[0]?.config.budgetJson).toEqual({ maxSteps: 42 });
    expect(updated[0]?.config.color).toBe('#ff0000');
  });

  test('parentId switch derives level', async () => {
    const updated: AgentRecord[] = [];
    const rows = [agentRecord({}), agentRecord({ id: 'child-1', name: 'Kid', level: 'delegate' })];
    const reg = registry(rows, updated);
    const port = new OrgAgentsCatalogPort({
      orgId: 'org-1',
      agents: reg,
      providers: providers(),
      models: models(),
      writes: writes(),
    });
    await port.patch(scope(), 'child-1', { parentId: null });
    expect(updated[0]?.level).toBe('top');
  });

  test('name conflicts and unknown models fail without update', async () => {
    const updated: AgentRecord[] = [];
    const rows = [agentRecord({}), agentRecord({ id: 'agent-2', name: 'Taken' })];
    const reg = registry(rows, updated);
    const port = new OrgAgentsCatalogPort({
      orgId: 'org-1',
      agents: reg,
      providers: providers(),
      models: models(),
      writes: writes(),
    });
    await expect(port.patch(scope(), 'agent-top', { name: 'Taken' })).rejects.toThrow(
      'agent name taken in org',
    );
    await expect(
      port.patch(scope(), 'agent-top', { model: { provider: 'openai', model: 'nope' } }),
    ).rejects.toThrow('model not found: openai/nope');
    expect(updated).toHaveLength(0);
  });

  test('permissions patch replaces config.permissionsJson and keeps the rest', async () => {
    const updated: AgentRecord[] = [];
    const rows = [
      agentRecord({
        config: { graphJson: { nodes: [] }, permissionsJson: { 'tool:mcp': 'deny' } },
      }),
    ];
    const reg = registry(rows, updated);
    const port = new OrgAgentsCatalogPort({
      orgId: 'org-1',
      agents: reg,
      providers: providers(),
      models: models(),
      writes: writes(),
    });
    await port.patch(scope(), 'agent-top', {
      permissions: {
        'tool:write_file': 'allow',
        'tool:agents_spawn': 'ask',
        'tool:terminal:read': 'allow',
        'tool:terminal:spawn': 'deny',
      },
      budget: { maxSteps: 7 },
    });
    expect(updated).toHaveLength(1);
    expect(updated[0]?.config.permissionsJson).toEqual({
      'tool:write_file': 'allow',
      'tool:agents_spawn': 'ask',
      'tool:terminal:read': 'allow',
      'tool:terminal:spawn': 'deny',
    });
    expect(updated[0]?.config.budgetJson).toEqual({ maxSteps: 7 });
    expect(updated[0]?.config.graphJson).toEqual({ nodes: [] });
  });

  test('guards patch replaces config.guardsJson and rejects guards inside config', async () => {
    const updated: AgentRecord[] = [];
    const rows = [agentRecord({ config: { graphJson: { nodes: [] } } })];
    const reg = registry(rows, updated);
    const port = new OrgAgentsCatalogPort({
      orgId: 'org-1',
      agents: reg,
      providers: providers(),
      models: models(),
      writes: writes(),
    });
    await port.patch(scope(), 'agent-top', {
      guards: [
        { id: 'protect', tool: 'edit_*', path: '**/*.spec.ts', decision: 'deny', reason: 'tests' },
      ],
    });
    expect(updated[0]?.config.guardsJson).toEqual([
      { id: 'protect', tool: 'edit_*', path: '**/*.spec.ts', decision: 'deny', reason: 'tests' },
    ]);
    await expect(
      port.patch(scope(), 'agent-top', {
        config: { guardsJson: [{ tool: 'edit_file', decision: 'deny' }] },
      }),
    ).rejects.toThrow('guards must be set via the guards field');
  });

  test('permissions patch rejects legacy operation keys without writing', async () => {
    const updated: AgentRecord[] = [];
    const rows = [agentRecord({})];
    const reg = registry(rows, updated);
    const port = new OrgAgentsCatalogPort({
      orgId: 'org-1',
      agents: reg,
      providers: providers(),
      models: models(),
      writes: writes(),
    });
    await expect(
      port.patch(scope(), 'agent-top', {
        permissions: { 'fs.write': 'allow' as never },
      }),
    ).rejects.toThrow('is not a tool policy key');
    expect(updated).toHaveLength(0);
  });

  test('permissions keys inside a config patch fail with an explicit error', async () => {
    const updated: AgentRecord[] = [];
    const rows = [agentRecord({})];
    const reg = registry(rows, updated);
    const port = new OrgAgentsCatalogPort({
      orgId: 'org-1',
      agents: reg,
      providers: providers(),
      models: models(),
      writes: writes(),
    });
    await expect(
      port.patch(scope(), 'agent-top', {
        config: { permissionsJson: { 'tool:agents_spawn': 'allow' }, color: '#fff' },
      }),
    ).rejects.toThrow(
      'permissions must be set via the permissions field as tool policy keys (tool:<toolName> or tool:<toolName>:<action>), not config.permissionsJson',
    );
    expect(updated).toHaveLength(0);
  });
});
