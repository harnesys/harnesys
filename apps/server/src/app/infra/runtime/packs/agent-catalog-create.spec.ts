import { describe, expect, test } from 'bun:test';
import type { AgentCatalogCreateInput, AgentGraph, CapabilityScope } from 'harnesys';
import { MemoryAgentRegistry } from '../../../application/actors/actor-directory.fixture.ts';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import { agentPackDeclarations } from '../../../domain/agent/agent-pack-config.ts';
import { agentCatalogCreate } from './agent-catalog-create.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';

function agentRecord(id: string, name: string): AgentRecord {
  return {
    id,
    orgId: ORG,
    name,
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
  };
}

function scope(): CapabilityScope {
  return { orgId: ORG, agentId: 'creator', sourceIds: [], threadId: 'thread-1' };
}

interface FixtureOptions {
  defaultModelId?: string;
  providerExists?: boolean;
  modelExists?: boolean;
}

function fixture(options: FixtureOptions = {}): {
  agents: MemoryAgentRegistry;
  createAgent: (input: AgentCatalogCreateInput, scope: CapabilityScope) => Promise<AgentRecord>;
} {
  const agents = new MemoryAgentRegistry();
  const model = { id: 'model-1', providerId: 'provider-1', name: 'model-1' };
  const provider = { id: 'provider-1', name: 'provider-1', enabled: true };
  const createAgent = agentCatalogCreate({
    orgId: ORG,
    agents,
    providers: {
      findById: async () => provider,
      findByName: async () => (options.providerExists === false ? undefined : provider),
    } as never,
    models: {
      findById: async () => (options.modelExists === false ? undefined : model),
      findByProviderAndName: async () => (options.modelExists === false ? undefined : model),
    } as never,
    settings: {
      get: () => ({ defaultModelId: options.defaultModelId ?? 'model-1' }),
      load: async () => ({ defaultModelId: options.defaultModelId ?? 'model-1' }),
    } as never,
  });
  return { agents, createAgent };
}

async function create(
  input: AgentCatalogCreateInput,
  options: FixtureOptions = {},
): Promise<AgentRecord> {
  const { agents, createAgent } = fixture(options);
  await agents.insert(agentRecord('creator', 'Creator'));
  return await createAgent(input, scope());
}

describe('agentCatalogCreate permissions validation', () => {
  test('rejects legacy operation permission keys before write', async () => {
    const { agents, createAgent } = fixture();
    await agents.insert(agentRecord('creator', 'Creator'));
    await expect(
      createAgent(
        {
          name: 'Legacy',
          role: 'worker',
          instructions: 'work',
          tools: [],
          permissions: { 'fs.write': 'allow' as never },
        },
        scope(),
      ),
    ).rejects.toThrow('is not a tool policy key');
    expect((await agents.list(ORG)).map((agent) => agent.name)).toEqual(['Creator']);
  });
});

describe('agentCatalogCreate pack declarations', () => {
  test('an empty pack map with an empty tool allowlist stays explicit and does not default packs', async () => {
    const created = await create({
      name: 'Empty packs',
      role: 'worker',
      instructions: 'work',
      tools: [],
      packs: {},
    });

    expect(created.config.capabilitiesJson).toEqual({});
    expect(created.config.capabilitiesExplicit).toBe(true);
    const parsed = agentPackDeclarations(created.config);
    expect(parsed.explicit).toBe(true);
    expect(parsed.packs).toEqual({});

    const withoutTools = await create({
      name: 'Empty packs without tools',
      role: 'worker',
      instructions: 'work',
      packs: {},
    });
    expect(withoutTools.config.capabilitiesExplicit).toBe(true);
    expect(agentPackDeclarations(withoutTools.config).packs).toEqual({});
  });
});

describe('agentCatalogCreate model validation before write', () => {
  const base = { name: 'Orphan', role: 'worker', instructions: 'work', tools: [] };
  const legacyGraph: AgentGraph = {
    nodes: {
      start: { type: 'core:start' },
      think: {
        type: 'llm:generate',
        prompt: 'main',
        messages: '$state.messages',
        model: 'legacy-model',
      },
      end: { type: 'core:end' },
    },
    edges: [
      { from: 'start', to: 'think' },
      { from: 'think', to: 'end' },
    ],
    primary: 'think',
  };

  test('a missing default model fails before any agent row is written', async () => {
    const { agents, createAgent } = fixture({ defaultModelId: '' });
    await agents.insert(agentRecord('creator', 'Creator'));

    await expect(createAgent(base, scope())).rejects.toThrow('Set a default model');
    expect((await agents.list(ORG)).map((agent) => agent.name)).toEqual(['Creator']);
  });

  test('an unknown explicit provider fails before any agent row is written', async () => {
    const { agents, createAgent } = fixture({ providerExists: false });
    await agents.insert(agentRecord('creator', 'Creator'));

    await expect(
      createAgent({ ...base, model: { provider: 'missing', model: 'gpt-5' } }, scope()),
    ).rejects.toThrow('model provider not found: missing');
    expect((await agents.list(ORG)).map((agent) => agent.name)).toEqual(['Creator']);
  });

  test('an unknown explicit model fails before any agent row is written', async () => {
    const { agents, createAgent } = fixture({ modelExists: false });
    await agents.insert(agentRecord('creator', 'Creator'));

    await expect(
      createAgent({ ...base, model: { provider: 'provider-1', model: 'gpt-5' } }, scope()),
    ).rejects.toThrow('model not found: provider-1/gpt-5');
    expect((await agents.list(ORG)).map((agent) => agent.name)).toEqual(['Creator']);
  });

  test('an invalid graph is rejected before any agent row is written', async () => {
    const { agents, createAgent } = fixture();
    await agents.insert(agentRecord('creator', 'Creator'));
    const invalid = JSON.parse(
      '{"nodes":[{"id":"start","type":"not-a-real-node-type"}],"edges":[{"id":"e1","from":"start","to":"missing-node"}]}',
    ) as AgentGraph;

    await expect(createAgent({ ...base, graph: invalid }, scope())).rejects.toThrow(
      'invalid agent graph',
    );
    expect((await agents.list(ORG)).map((agent) => agent.name)).toEqual(['Creator']);
  });

  test('an unresolvable graph node model is reseeded before the row is written', async () => {
    const created = await create({ ...base, graph: legacyGraph });
    const graph = created.config.graphJson as AgentGraph;
    expect(graph.nodes.think).toMatchObject({
      model: { provider: 'provider-1', model: 'model-1' },
    });
  });

  test('valid model refs and the org-decision route sentinel are preserved', async () => {
    const graph: AgentGraph = {
      nodes: {
        start: { type: 'core:start' },
        think: {
          type: 'llm:generate',
          prompt: 'main',
          messages: '$state.messages',
          model: { provider: 'provider-1', model: 'model-1' },
        },
        route: {
          type: 'control:route',
          routes: [{ key: 'done' }],
          model: 'org-decision',
        },
        end: { type: 'core:end' },
      },
      edges: [
        { from: 'start', to: 'think' },
        { from: 'think', to: 'route' },
        { from: 'route', to: 'end', when: '$output.route = "done"' },
        { from: 'route', to: 'end' },
      ],
      primary: 'think',
    };
    const created = await create({ ...base, graph });
    const saved = created.config.graphJson as AgentGraph;
    expect(saved.nodes.think).toMatchObject({
      model: { provider: 'provider-1', model: 'model-1' },
    });
    expect(saved.nodes.route).toMatchObject({ model: 'org-decision' });
  });

  test('an unresolvable graph node model with no default fails before write', async () => {
    const { agents, createAgent } = fixture({ defaultModelId: '' });
    await agents.insert(agentRecord('creator', 'Creator'));

    await expect(createAgent({ ...base, graph: legacyGraph }, scope())).rejects.toThrow(
      'Set a default model',
    );
    expect((await agents.list(ORG)).map((agent) => agent.name)).toEqual(['Creator']);
  });
});
