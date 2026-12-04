import { describe, expect, test } from 'bun:test';
import type { AgentCatalogCreateInput, CapabilityScope } from 'harnesys';
import { MemoryActorStore } from '../../../application/actors/actor-directory.fixture.ts';
import { agentActorInput } from '../../../application/actors/actor-sync.targets.ts';
import { departAgentActor } from '../../../application/actors/agent-actor-sync.ts';
import type { ActorRecord } from '../../../domain/actor/actor.ts';
import { AgentHasActiveRunException } from '../../../domain/agent/agent.error.ts';
import type { AgentPatch, AgentRecord } from '../../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import { OrgTransactionPort } from '../../../domain/persistence/org-transaction.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../../domain/provider/llm-provider.port.ts';
import { directTransactions } from '../../persistence/transaction/org-transaction.fixture.ts';
import { OrgAgentsCatalogPort } from './org-agents-catalog.port.ts';

const NOW = '2026-01-01T00:00:00.000Z';
const ORG = 'org-1';

function agentRecord(parts: Partial<AgentRecord> = {}): AgentRecord {
  return {
    id: 'agent-top',
    orgId: ORG,
    name: 'LeadIntake',
    role: 'intake',
    instructions: 'old instructions',
    modelId: 'model-1',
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
    ...parts,
  };
}

class MemoryAgentRegistry extends AgentRegistryPort {
  rows: AgentRecord[] = [];

  async list(orgId: string): Promise<AgentRecord[]> {
    return this.rows.filter((row) => row.orgId === orgId);
  }

  async findById(orgId: string, id: string): Promise<AgentRecord | undefined> {
    return this.rows.find((row) => row.orgId === orgId && row.id === id);
  }

  async findByName(orgId: string, name: string): Promise<AgentRecord | undefined> {
    return this.rows.find((row) => row.orgId === orgId && row.name === name);
  }

  async insert(record: AgentRecord): Promise<AgentRecord> {
    this.rows.push(record);
    return record;
  }

  async update(orgId: string, id: string, patch: AgentPatch): Promise<AgentRecord> {
    const index = this.rows.findIndex((row) => row.orgId === orgId && row.id === id);
    const current = this.rows[index];
    if (current === undefined) {
      throw new Error(`agent not found: ${id}`);
    }
    const updated = { ...current, ...patch };
    this.rows[index] = updated;
    return updated;
  }

  async delete(orgId: string, id: string): Promise<void> {
    this.rows = this.rows.filter((row) => row.orgId !== orgId || row.id !== id);
  }
}

class FailingActorStore extends MemoryActorStore {
  override async create(): Promise<ActorRecord> {
    throw new Error('actor write failed');
  }
}

class SnapshotTransactions extends OrgTransactionPort {
  constructor(private readonly registry: MemoryAgentRegistry) {
    super();
  }

  async runInTransaction<T>(_orgId: string, work: () => T | Promise<T>): Promise<T> {
    const snapshot = this.registry.rows.map((row) => ({ ...row }));
    try {
      return await work();
    } catch (error) {
      this.registry.rows = snapshot;
      throw error;
    }
  }

  afterCommit(_orgId: string, work: () => void | Promise<void>): void {
    void work();
  }
}

function portOf(options: {
  registry: MemoryAgentRegistry;
  actors?: MemoryActorStore;
  transactions?: OrgTransactionPort;
  deleteAgent?: (orgId: string, agentId: string) => Promise<void>;
}): OrgAgentsCatalogPort {
  const { registry, actors, transactions } = options;
  const createAgent = async (input: AgentCatalogCreateInput) =>
    await registry.insert(
      agentRecord({
        id: 'agent-created',
        name: input.name.trim(),
        parentId: input.parentId ?? null,
        level: input.parentId === undefined ? 'top' : 'delegate',
        config: input.color === undefined ? {} : { color: input.color },
      }),
    );
  const deleteAgent =
    options.deleteAgent ??
    (async (orgId: string, agentId: string) => {
      await registry.delete(orgId, agentId);
      if (actors !== undefined) {
        await departAgentActor(actors, orgId, agentId);
      }
    });
  return new OrgAgentsCatalogPort({
    orgId: ORG,
    agents: registry,
    providers: providers(),
    models: models(),
    writes:
      actors === undefined
        ? { kind: 'unavailable', reason: 'agent writes are not wired in this test' }
        : {
            kind: 'local',
            createAgent,
            deleteAgent,
            actors,
            transactions: transactions ?? directTransactions(),
          },
  });
}

function providers(): LlmProviderPort {
  const port: Pick<LlmProviderPort, 'findById' | 'findByName'> = {
    findById: async () => undefined,
    findByName: async () => undefined,
  };
  return port as LlmProviderPort;
}

function models(): LlmModelPort {
  const port: Pick<LlmModelPort, 'findById' | 'findByProviderAndName'> = {
    findById: async () => undefined,
    findByProviderAndName: async () => undefined,
  };
  return port as LlmModelPort;
}

function scope(): CapabilityScope {
  return { orgId: ORG, agentId: 'caller-1', sourceIds: [], threadId: 'thread-1' };
}

async function seedActor(actors: MemoryActorStore, agent: AgentRecord): Promise<void> {
  await actors.create(agentActorInput(ORG, agent));
}

describe('OrgAgentsCatalogPort actor sync', () => {
  test('create writes a listed actor for a top-level agent', async () => {
    const registry = new MemoryAgentRegistry();
    const actors = new MemoryActorStore();
    const port = portOf({ registry, actors });

    await port.create(scope(), {
      name: 'Lead Intake',
      role: 'intake',
      instructions: 'route work',
      color: '#3366ff',
    });

    expect(await actors.findByRef(ORG, 'agent', 'agent-created')).toMatchObject({
      displayName: 'Lead Intake',
      handle: 'lead-intake',
      color: '#3366ff',
      status: 'active',
      listed: true,
    });
  });

  test('delegate create writes an unlisted actor', async () => {
    const registry = new MemoryAgentRegistry();
    const actors = new MemoryActorStore();
    const port = portOf({ registry, actors });

    await port.create(scope(), {
      name: 'Helper',
      role: 'operator',
      instructions: '',
      parentId: 'caller-1',
    });

    expect(await actors.findByRef(ORG, 'agent', 'agent-created')).toMatchObject({
      displayName: 'Helper',
      listed: false,
    });
  });

  test('patch syncs name, status and parent changes to the actor', async () => {
    const registry = new MemoryAgentRegistry();
    const row = agentRecord({ id: 'agent-top', name: 'Old Name' });
    registry.rows.push(row);
    const actors = new MemoryActorStore();
    await seedActor(actors, row);
    const port = portOf({ registry, actors });

    await port.patch(scope(), 'agent-top', {
      name: 'New Name',
      status: 'archived',
      parentId: 'caller-1',
    });

    expect(await actors.findByRef(ORG, 'agent', 'agent-top')).toMatchObject({
      displayName: 'New Name',
      handle: 'new-name',
      status: 'inactive',
      listed: false,
    });

    await port.patch(scope(), 'agent-top', { status: 'active', parentId: null });

    expect(await actors.findByRef(ORG, 'agent', 'agent-top')).toMatchObject({
      status: 'active',
      listed: true,
    });
  });

  test('remove marks the actor departed instead of deleting it', async () => {
    const registry = new MemoryAgentRegistry();
    const row = agentRecord({
      id: 'agent-child',
      name: 'Child',
      level: 'delegate',
      parentId: 'caller-1',
    });
    registry.rows.push(row);
    const actors = new MemoryActorStore();
    await seedActor(actors, row);
    const port = portOf({ registry, actors });

    expect(await port.remove(scope(), 'agent-child')).toEqual({ ok: true });
    expect(await registry.findById(ORG, 'agent-child')).toBeUndefined();
    expect(await actors.findByRef(ORG, 'agent', 'agent-child')).toMatchObject({
      status: 'departed',
    });
  });

  test('actor write failure rolls back the agent write inside transactions', async () => {
    const registry = new MemoryAgentRegistry();
    const transactions = new SnapshotTransactions(registry);
    const port = portOf({ registry, actors: new FailingActorStore(), transactions });

    await expect(
      port.create(scope(), { name: 'Broken', role: 'operator', instructions: '' }),
    ).rejects.toThrow('actor write failed');
    expect(registry.rows).toHaveLength(0);
  });

  test('remove delegates to deleteAgent after the own-delegate check', async () => {
    const registry = new MemoryAgentRegistry();
    const top = agentRecord({ id: 'agent-top', name: 'Top' });
    const child = agentRecord({
      id: 'agent-child',
      name: 'Child',
      level: 'delegate',
      parentId: 'caller-1',
    });
    registry.rows.push(top, child);
    const calls: string[] = [];
    const port = portOf({
      registry,
      actors: new MemoryActorStore(),
      deleteAgent: async (_orgId, agentId) => {
        calls.push(agentId);
      },
    });

    expect(await port.remove(scope(), 'agent-top')).toEqual({ error: 'not your delegate' });
    expect(calls).toEqual([]);
    expect(await port.remove(scope(), 'agent-child')).toEqual({ ok: true });
    expect(calls).toEqual(['agent-child']);
  });

  test('remove maps an active-run conflict to an error result', async () => {
    const registry = new MemoryAgentRegistry();
    const child = agentRecord({
      id: 'agent-child',
      name: 'Child',
      level: 'delegate',
      parentId: 'caller-1',
    });
    registry.rows.push(child);
    const port = portOf({
      registry,
      actors: new MemoryActorStore(),
      deleteAgent: async () => {
        throw new AgentHasActiveRunException('agent-child', ['run-1']);
      },
    });

    const result = await port.remove(scope(), 'agent-child');
    expect(result).toEqual({
      error: expect.stringContaining('Agent has an active run'),
    });
  });

  test('unavailable writes keep reads working and return an actionable error', async () => {
    const registry = new MemoryAgentRegistry();
    registry.rows.push(
      agentRecord({ id: 'agent-top', name: 'Top' }),
      agentRecord({
        id: 'agent-child',
        name: 'Child',
        level: 'delegate',
        parentId: 'caller-1',
      }),
    );
    const port = portOf({ registry });

    expect(await port.list(scope())).toHaveLength(2);
    await expect(
      port.create(scope(), { name: 'Helper', role: 'operator', instructions: '' }),
    ).rejects.toThrow('agent writes are not wired in this test');
    await expect(port.patch(scope(), 'agent-top', { name: 'Renamed' })).rejects.toThrow(
      'agent writes are not wired in this test',
    );
    expect(await port.remove(scope(), 'agent-child')).toEqual({
      error: 'agent writes are not wired in this test',
    });
  });
});
