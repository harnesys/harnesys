import { describe, expect, test } from 'bun:test';
import type { AgentCatalogCreateInput, CapabilityScope } from 'harnesys';
import { MemoryActorStore } from '../../../application/actors/actor-directory.fixture.ts';
import type { ActorRecord } from '../../../domain/actor/actor.ts';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../../domain/provider/llm-provider.port.ts';
import { directTransactions } from '../../persistence/transaction/org-transaction.fixture.ts';
import { OrgAgentsCatalogPort } from './org-agents-catalog.port.ts';

const NOW = '2026-01-01T00:00:00.000Z';
const ORG = 'org-1';

function agentRecord(ownerActorId: string | null): AgentRecord {
  return {
    id: 'agent-created',
    orgId: ORG,
    name: 'Lead Intake',
    role: 'intake',
    instructions: 'route work',
    modelId: 'model-1',
    budgetUsdDaily: null,
    level: 'top',
    parentId: null,
    departmentId: null,
    ownerActorId,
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

class OwnerRegistry extends AgentRegistryPort {
  rows: AgentRecord[] = [];

  async list(orgId: string): Promise<AgentRecord[]> {
    return this.rows.filter((row) => row.orgId === orgId);
  }

  async findById(orgId: string, id: string): Promise<AgentRecord | undefined> {
    return this.rows.find((row) => row.orgId === orgId && row.id === id);
  }

  async findByName(): Promise<AgentRecord | undefined> {
    return undefined;
  }

  async insert(record: AgentRecord): Promise<AgentRecord> {
    this.rows.push(record);
    return record;
  }

  async update(): Promise<AgentRecord> {
    throw new Error('not used');
  }

  async delete(): Promise<void> {}
}

function portOf(registry: OwnerRegistry, actors: MemoryActorStore, ownerActorId: string | null) {
  const createAgent = async (input: AgentCatalogCreateInput) =>
    await registry.insert({
      ...agentRecord(ownerActorId),
      name: input.name,
      role: input.role,
      instructions: input.instructions,
    });
  return new OrgAgentsCatalogPort({
    orgId: ORG,
    agents: registry,
    providers: providerPort(),
    models: modelPort(),
    writes: {
      kind: 'local',
      createAgent,
      deleteAgent: async () => {},
      actors,
      transactions: directTransactions(),
    },
  });
}

function providerPort(): LlmProviderPort {
  const port: Pick<LlmProviderPort, 'findById' | 'findByName'> = {
    findById: async () => undefined,
    findByName: async () => undefined,
  };
  return port as LlmProviderPort;
}

function modelPort(): LlmModelPort {
  const port: Pick<LlmModelPort, 'findById' | 'findByProviderAndName'> = {
    findById: async () => undefined,
    findByProviderAndName: async () => undefined,
  };
  return port as LlmModelPort;
}

function scope(): CapabilityScope {
  return { orgId: ORG, agentId: 'caller-1', sourceIds: [], threadId: 'thread-1' };
}

async function user(actors: MemoryActorStore, status: 'active' | 'departed'): Promise<ActorRecord> {
  return await actors.create({
    orgId: ORG,
    kind: 'user',
    refId: 'user-owner',
    displayName: 'Anna Petrova',
    handle: null,
    avatar: null,
    color: null,
    status,
    listed: true,
  });
}

describe('OrgAgentsCatalogPort owner fields', () => {
  test('echoes the inherited active owner', async () => {
    const registry = new OwnerRegistry();
    const actors = new MemoryActorStore();
    const owner = await user(actors, 'active');
    const port = portOf(registry, actors, owner.id);

    const created = await port.create(scope(), {
      name: 'Lead Intake',
      role: 'intake',
      instructions: 'route work',
    });

    expect(created.ownerActorId).toBe(owner.id);
    expect(created.owner).toMatchObject({ id: owner.id, kind: 'user' });
    expect(created.ownerWarning).toBeNull();
  });

  test('warns when the creator has no owner', async () => {
    const created = await portOf(new OwnerRegistry(), new MemoryActorStore(), null).create(
      scope(),
      {
        name: 'Lead Intake',
        role: 'intake',
        instructions: 'route work',
      },
    );

    expect(created.ownerActorId).toBeNull();
    expect(created.owner).toBeNull();
    expect(created.ownerWarning).toContain('No owner is assigned');
    expect(created.ownerWarning).toContain('org_agent_owner_set');
    expect(created.ownerWarning).toContain('agent-created');
  });

  test('keeps a broken configured owner and warns instead of nulling it', async () => {
    const registry = new OwnerRegistry();
    const actors = new MemoryActorStore();
    const departed = await user(actors, 'departed');
    const port = portOf(registry, actors, departed.id);

    const created = await port.create(scope(), {
      name: 'Lead Intake',
      role: 'intake',
      instructions: 'route work',
    });

    expect(created.ownerActorId).toBe(departed.id);
    expect(created.owner).toBeNull();
    expect(created.ownerWarning).toContain('is unusable');
    expect(created.ownerWarning).toContain('is departed');
    expect(await registry.findById(ORG, 'agent-created')).toMatchObject({
      ownerActorId: departed.id,
    });
  });
});
