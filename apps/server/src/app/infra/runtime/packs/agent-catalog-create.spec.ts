import { describe, expect, test } from 'bun:test';
import type { AgentCatalogCreateInput, CapabilityScope } from 'harnesys';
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
    defaultRunDirectory: null,
    config: {},
    hooks: [],
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function scope(): CapabilityScope {
  return { orgId: ORG, agentId: 'creator', sourceIds: [], threadId: 'thread-1' };
}

async function create(input: AgentCatalogCreateInput): Promise<AgentRecord> {
  const agents = new MemoryAgentRegistry();
  await agents.insert(agentRecord('creator', 'Creator'));
  const createAgent = agentCatalogCreate({
    orgId: ORG,
    agents,
    providers: {
      findById: async () => ({ id: 'provider-1', name: 'provider-1', enabled: true }),
    } as never,
    models: {
      findById: async () => ({ id: 'model-1', providerId: 'provider-1', name: 'model-1' }),
    } as never,
    settings: {
      get: () => ({ defaultModelId: 'model-1' }),
    } as never,
  });
  return await createAgent(input, scope());
}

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
