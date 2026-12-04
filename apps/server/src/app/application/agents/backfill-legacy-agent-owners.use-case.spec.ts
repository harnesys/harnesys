import { describe, expect, test } from 'bun:test';
import type { MachineOrgEntry } from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import {
  AgentOwnerBackfillStatePort,
  type AgentOwnerBackfillStateRecord,
} from '../../domain/agent/agent-owner-backfill-state.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { directTransactions } from '../../infra/persistence/transaction/org-transaction.fixture.ts';
import {
  MemoryActorStore,
  MemoryAgentRegistry,
  MemoryMembershipRepository,
  NullActorLogger,
} from '../actors/actor-directory.fixture.ts';
import { BackfillLegacyAgentOwnersUseCase } from './backfill-legacy-agent-owners.use-case.ts';

const ORG = 'org-1';
const NOW = '2026-12-04T00:00:00.000Z';

class FakeOrgStore extends OrgMachineStore {
  entries: MachineOrgEntry[] = [{ orgId: ORG, name: 'Acme', description: '', role: 'relay' }];

  list(): MachineOrgEntry[] {
    return this.entries;
  }

  upsert(entry: MachineOrgEntry): void {
    this.entries = [...this.entries.filter((row) => row.orgId !== entry.orgId), entry];
  }

  remove(orgId: string): void {
    this.entries = this.entries.filter((row) => row.orgId !== orgId);
  }

  getActive(): string | null {
    return null;
  }

  setActive(): void {}

  get(orgId: string): MachineOrgEntry | undefined {
    return this.entries.find((row) => row.orgId === orgId);
  }
}

class MemoryBackfillStateStore extends AgentOwnerBackfillStatePort {
  readonly rows = new Map<string, AgentOwnerBackfillStateRecord>();
  readonly failingOrgs = new Set<string>();

  async find(orgId: string): Promise<AgentOwnerBackfillStateRecord | null> {
    if (this.failingOrgs.has(orgId)) {
      throw new Error(`state store failed for ${orgId}`);
    }
    return this.rows.get(orgId) ?? null;
  }

  async record(state: AgentOwnerBackfillStateRecord): Promise<void> {
    if (!this.rows.has(state.orgId)) {
      this.rows.set(state.orgId, state);
    }
  }
}

function agentRecord(
  id: string,
  ownerActorId: string | null,
  parentId: string | null = null,
): AgentRecord {
  return {
    id,
    orgId: ORG,
    name: id,
    role: 'operator',
    instructions: '',
    modelId: 'model-1',
    budgetUsdDaily: null,
    level: parentId === null ? 'top' : 'delegate',
    parentId,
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

async function userActor(
  actors: MemoryActorStore,
  refId: string,
  status: 'active' | 'departed' = 'active',
): Promise<ActorRecord> {
  return await actors.create({
    orgId: ORG,
    kind: 'user',
    refId,
    displayName: refId,
    handle: refId,
    avatar: null,
    color: null,
    status,
    listed: true,
  });
}

function harness(options: {
  actors: MemoryActorStore;
  memberships: MemoryMembershipRepository;
  agents: MemoryAgentRegistry;
  states: MemoryBackfillStateStore;
  store?: FakeOrgStore;
}): BackfillLegacyAgentOwnersUseCase {
  return new BackfillLegacyAgentOwnersUseCase(
    options.store ?? new FakeOrgStore(),
    options.actors,
    options.memberships,
    options.agents,
    options.states,
    directTransactions(),
    new NullActorLogger(),
  );
}

function membership(userId: string, capabilities: string[]) {
  return { userId, orgId: ORG, capabilities, updatedAt: NOW };
}

describe('BackfillLegacyAgentOwnersUseCase', () => {
  test('applies only with one active person and the same org.delete membership, then marks applied', async () => {
    const actors = new MemoryActorStore();
    const memberships = new MemoryMembershipRepository();
    const agents = new MemoryAgentRegistry();
    const states = new MemoryBackfillStateStore();
    const owner = await userActor(actors, 'user-owner');
    memberships.items.push(membership('user-owner', ['org.delete']));
    agents.items.push(
      agentRecord('agent-null', null),
      agentRecord('agent-configured', 'actor-configured'),
      agentRecord('agent-delegate', null, 'agent-null'),
    );
    const backfill = harness({ actors, memberships, agents, states });

    const first = await backfill.execute();

    expect(first).toMatchObject({ appliedOrgs: 1, agentsUpdated: 2, failedOrgs: 0 });
    expect(await agents.findById(ORG, 'agent-null')).toMatchObject({ ownerActorId: owner.id });
    expect(await agents.findById(ORG, 'agent-delegate')).toMatchObject({ ownerActorId: owner.id });
    expect(await agents.findById(ORG, 'agent-configured')).toMatchObject({
      ownerActorId: 'actor-configured',
    });
    expect(states.rows.get(ORG)).toMatchObject({
      status: 'applied',
      activePeople: 1,
      ownerCandidates: 1,
      updatedAgents: 2,
    });

    agents.items.push(agentRecord('agent-later', null));
    const second = await backfill.execute();

    expect(second).toMatchObject({ alreadyRecordedOrgs: 1, agentsUpdated: 0 });
    expect(await agents.findById(ORG, 'agent-later')).toMatchObject({ ownerActorId: null });
    expect(states.rows.get(ORG)?.updatedAgents).toBe(2);
  });

  test('skips a multi-person org and records the reason without touching owners', async () => {
    const actors = new MemoryActorStore();
    const memberships = new MemoryMembershipRepository();
    const agents = new MemoryAgentRegistry();
    const states = new MemoryBackfillStateStore();
    await userActor(actors, 'user-a');
    await userActor(actors, 'user-b');
    memberships.items.push(
      membership('user-a', ['org.delete']),
      membership('user-b', ['org.delete']),
    );
    agents.items.push(agentRecord('agent-null', null));
    const backfill = harness({ actors, memberships, agents, states });

    const summary = await backfill.execute();

    expect(summary).toMatchObject({ appliedOrgs: 0, skippedOrgs: 1, agentsUpdated: 0 });
    expect(await agents.findById(ORG, 'agent-null')).toMatchObject({ ownerActorId: null });
    expect(states.rows.get(ORG)).toMatchObject({
      status: 'skipped',
      activePeople: 2,
      ownerCandidates: 2,
      updatedAgents: 0,
    });
    expect(states.rows.get(ORG)?.reason).toContain('exactly one active person');
  });

  test('skips a single-person org whose only membership does not grant org.delete', async () => {
    const actors = new MemoryActorStore();
    const memberships = new MemoryMembershipRepository();
    const agents = new MemoryAgentRegistry();
    const states = new MemoryBackfillStateStore();
    await userActor(actors, 'user-owner');
    memberships.items.push(membership('user-owner', ['desk.write']));
    agents.items.push(agentRecord('agent-null', null));
    const backfill = harness({ actors, memberships, agents, states });

    await backfill.execute();

    expect(await agents.findById(ORG, 'agent-null')).toMatchObject({ ownerActorId: null });
    expect(states.rows.get(ORG)).toMatchObject({
      status: 'skipped',
      ownerCandidates: 0,
    });
  });

  test('skips when the only org.delete membership belongs to a different user', async () => {
    const actors = new MemoryActorStore();
    const memberships = new MemoryMembershipRepository();
    const agents = new MemoryAgentRegistry();
    const states = new MemoryBackfillStateStore();
    await userActor(actors, 'user-owner');
    memberships.items.push(membership('user-other', ['org.delete']));
    agents.items.push(agentRecord('agent-null', null));
    const backfill = harness({ actors, memberships, agents, states });

    await backfill.execute();

    expect(await agents.findById(ORG, 'agent-null')).toMatchObject({ ownerActorId: null });
    expect(states.rows.get(ORG)?.reason).toContain('belongs to user user-other');
  });

  test('keeps boot running when one org fails', async () => {
    const actors = new MemoryActorStore();
    const states = new MemoryBackfillStateStore();
    states.failingOrgs.add('org-broken');
    const agents = new MemoryAgentRegistry();
    const store = new FakeOrgStore();
    store.entries = [
      { orgId: 'org-broken', name: 'Broken', description: '', role: 'relay' },
      { orgId: ORG, name: 'Acme', description: '', role: 'relay' },
    ];
    const owner = await userActor(actors, 'user-owner');
    const memberships = new MemoryMembershipRepository();
    memberships.items.push(membership('user-owner', ['org.delete']));
    agents.items.push({
      ...agentRecord('agent-null', null),
      orgId: ORG,
    });
    const backfill = harness({ actors, memberships, agents, states, store });

    const summary = await backfill.execute();

    expect(summary.failedOrgs).toBe(1);
    expect(summary.appliedOrgs).toBe(1);
    expect(await agents.findById(ORG, 'agent-null')).toMatchObject({ ownerActorId: owner.id });
  });
});
