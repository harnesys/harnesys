import { describe, expect, test } from 'bun:test';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { packsFromConfig } from '../../domain/agent/agent-pack-config.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { directTransactions } from '../../infra/persistence/transaction/org-transaction.fixture.ts';
import { MemoryActorStore, MemoryAgentRegistry } from '../actors/actor-directory.fixture.ts';
import { DepartmentMembershipService } from '../departments/department-membership.service.ts';
import { UpdateAgentUseCase } from './update-agent.use-case.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';

function agentRecord(overrides: Partial<AgentRecord> & Pick<AgentRecord, 'id'>): AgentRecord {
  return {
    orgId: ORG,
    name: overrides.id,
    role: 'coder',
    instructions: 'do the work',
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
    config: {},
    hooks: [],
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function useCase(agents: MemoryAgentRegistry, actors: MemoryActorStore): UpdateAgentUseCase {
  return new UpdateAgentUseCase(
    agents,
    {} as DepartmentRegistryPort,
    {} as ModePresetRegistryPort,
    {} as ExecutionProfilePort,
    {} as SourceRegistryPort,
    {} as HostFsLayoutPort,
    {
      get: () => ({ id: 'host-1', name: 'Host', listen: '127.0.0.1:0', token: 'token' }),
    } as MachineConfigPort,
    actors,
    {} as DepartmentMembershipService,
    directTransactions(),
    {
      load: async () => ({ defaultModelId: 'model-1' }),
    } as never,
    {
      findById: async () => ({
        id: 'model-1',
        providerId: 'provider-1',
        name: 'gpt-4o',
      }),
    } as never,
    {
      findById: async () => ({ id: 'provider-1', name: 'openai', enabled: true }),
    } as never,
  );
}

describe('UpdateAgentUseCase pack declarations', () => {
  test('unrelated updates and tools clears preserve an existing explicit marker', async () => {
    const agents = new MemoryAgentRegistry();
    const actors = new MemoryActorStore();
    await agents.insert(
      agentRecord({
        id: 'agent-1',
        name: 'One',
        config: {
          capabilitiesJson: {},
          capabilitiesExplicit: true,
          toolsJson: ['read_file'],
        },
      }),
    );

    const renamed = await useCase(agents, actors).execute({
      orgId: ORG,
      agentId: 'agent-1',
      body: { name: 'Renamed' },
    });
    expect(renamed.config?.capabilitiesExplicit).toBe(true);
    expect(packsFromConfig(renamed.config ?? {})).toEqual({});

    const cleared = await useCase(agents, actors).execute({
      orgId: ORG,
      agentId: 'agent-1',
      body: { tools: null },
    });
    expect(cleared.config?.capabilitiesExplicit).toBe(true);
    expect(cleared.config?.capabilitiesJson).toEqual({});
    expect(cleared.config?.toolsJson).toBeUndefined();

    const configOnly = await useCase(agents, actors).execute({
      orgId: ORG,
      agentId: 'agent-1',
      body: { config: { color: 'red' } },
    });
    expect(configOnly.config?.capabilitiesExplicit).toBe(true);
    expect(packsFromConfig(configOnly.config ?? {})).toEqual({});

    await agents.insert(
      agentRecord({
        id: 'agent-legacy',
        name: 'Legacy',
        config: { capabilitiesJson: { files: {} }, toolsJson: ['read_file'] },
      }),
    );
    const echoed = await useCase(agents, actors).execute({
      orgId: ORG,
      agentId: 'agent-legacy',
      body: {
        config: {
          capabilitiesJson: { files: {} },
          toolsJson: ['read_file'],
          color: 'blue',
        },
      },
    });
    expect(echoed.config?.capabilitiesExplicit).toBeUndefined();
  });

  test('replacing capabilities marks the merged config explicit', async () => {
    const agents = new MemoryAgentRegistry();
    const actors = new MemoryActorStore();
    await agents.insert(
      agentRecord({
        id: 'agent-2',
        name: 'Two',
        config: { capabilitiesJson: { files: {} }, toolsJson: ['read_file'] },
      }),
    );

    const updated = await useCase(agents, actors).execute({
      orgId: ORG,
      agentId: 'agent-2',
      body: { config: { capabilitiesJson: {} } },
    });

    expect(updated.config?.capabilitiesExplicit).toBe(true);
    expect(packsFromConfig(updated.config ?? {})).toEqual({});
  });

  test('per-action permission keys round-trip through config', async () => {
    const agents = new MemoryAgentRegistry();
    const actors = new MemoryActorStore();
    await agents.insert(agentRecord({ id: 'agent-3', name: 'Three' }));
    const permissions = {
      'tool:write_file': 'ask' as const,
      'tool:terminal:read': 'allow' as const,
      'tool:terminal:spawn': 'deny' as const,
    };
    const updated = await useCase(agents, actors).execute({
      orgId: ORG,
      agentId: 'agent-3',
      body: { config: { permissionsJson: permissions } },
    });
    expect(updated.config?.permissionsJson).toEqual(permissions);
  });

  test('rejects legacy operation permission keys in config', async () => {
    const agents = new MemoryAgentRegistry();
    const actors = new MemoryActorStore();
    await agents.insert(agentRecord({ id: 'agent-4', name: 'Four' }));
    await expect(
      useCase(agents, actors).execute({
        orgId: ORG,
        agentId: 'agent-4',
        body: { config: { permissionsJson: { 'fs.write': 'allow' } } },
      }),
    ).rejects.toThrow('is not a tool policy key');
  });
});

describe('UpdateAgentUseCase graph validation and model seeding', () => {
  const invalidGraph = {
    nodes: {
      start: { type: 'core:start' },
      end: { type: 'core:end' },
    },
    edges: [],
  };
  const unmodeledGraph = {
    nodes: {
      start: { type: 'core:start' },
      think: { type: 'llm:generate', prompt: 'main', messages: '$state.messages' },
      end: { type: 'core:end' },
    },
    edges: [
      { from: 'start', to: 'think' },
      { from: 'think', to: 'end' },
    ],
    primary: 'think',
  };

  test('rejects a graph with structural errors instead of saving it', async () => {
    const agents = new MemoryAgentRegistry();
    const actors = new MemoryActorStore();
    await agents.insert(agentRecord({ id: 'agent-1', name: 'One' }));
    await expect(
      useCase(agents, actors).execute({
        orgId: ORG,
        agentId: 'agent-1',
        body: { config: { graphJson: invalidGraph } },
      }),
    ).rejects.toThrow('invalid agent graph');
    expect((await agents.findById(ORG, 'agent-1'))?.config.graphJson).toBeUndefined();
  });

  test('does not revalidate an unchanged stored graph on unrelated edits', async () => {
    const agents = new MemoryAgentRegistry();
    const actors = new MemoryActorStore();
    await agents.insert(
      agentRecord({
        id: 'agent-legacy',
        name: 'Legacy',
        config: { graphJson: invalidGraph },
      }),
    );
    const updated = await useCase(agents, actors).execute({
      orgId: ORG,
      agentId: 'agent-legacy',
      body: { name: 'Renamed', config: { graphJson: invalidGraph, color: 'blue' } },
    });
    expect(updated.name).toBe('Renamed');
    expect(updated.config?.color).toBe('blue');
  });

  test('seeds blank graph node models from the organization default on save', async () => {
    const agents = new MemoryAgentRegistry();
    const actors = new MemoryActorStore();
    await agents.insert(agentRecord({ id: 'agent-2', name: 'Two' }));
    const updated = await useCase(agents, actors).execute({
      orgId: ORG,
      agentId: 'agent-2',
      body: { config: { graphJson: unmodeledGraph } },
    });
    const graph = updated.config?.graphJson as {
      nodes: Record<string, { model?: { provider: string; model: string } }>;
      primary?: string;
    };
    expect(graph.nodes.think?.model).toEqual({ provider: 'openai', model: 'gpt-4o' });
    expect(graph.primary).toBe('think');
  });
});
