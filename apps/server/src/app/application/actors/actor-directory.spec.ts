import { describe, expect, test } from 'bun:test';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { MembershipRecord } from '../../domain/identity/membership-repository.port.ts';
import type { UserRecord } from '../../domain/identity/user-repository.port.ts';
import { createMemoryActorDirectory } from './actor-directory.fixture.ts';

function agentRecord(
  overrides: Partial<AgentRecord> & Pick<AgentRecord, 'id' | 'name'>,
): AgentRecord {
  const now = '2026-12-03T00:00:00.000Z';
  return {
    orgId: 'org-1',
    role: 'Operator',
    instructions: '',
    modelId: 'stub',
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
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function userRecord(overrides: Partial<UserRecord> & Pick<UserRecord, 'id' | 'login'>): UserRecord {
  const now = '2026-12-03T00:00:00.000Z';
  return {
    name: overrides.login,
    avatar: null,
    color: null,
    passwordHash: 'hash',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function membership(userId: string, orgId: string): MembershipRecord {
  return {
    userId,
    orgId,
    capabilities: ['desk.read'],
    updatedAt: '2026-12-03T00:00:00.000Z',
  };
}

function keyOf(orgId: string, kind: 'agent' | 'user', refId: string): string {
  return `${orgId}:${kind}:${refId}`;
}

describe('ActorDirectory reconcile', () => {
  test('creates one actor per agent and member and is idempotent', async () => {
    const context = createMemoryActorDirectory();
    context.agents.items = [
      agentRecord({ id: 'agent-1', name: 'Coder' }),
      agentRecord({
        id: 'agent-2',
        name: 'Coder Helper',
        parentId: 'agent-1',
        level: 'delegate',
        status: 'archived',
      }),
    ];
    context.memberships.items = [membership('user-1', 'org-1')];
    context.users.items.set('user-1', userRecord({ id: 'user-1', login: 'anna', name: 'Anna' }));

    const first = await context.directory.reconcileOrg('org-1');
    expect(first).toMatchObject({ agents: 2, members: 1, created: 3, updated: 0, departed: 0 });

    const second = await context.directory.reconcileOrg('org-1');
    expect(second).toMatchObject({ agents: 2, members: 1, created: 0, updated: 0, unchanged: 3 });
    expect(context.actors.rows.size).toBe(3);
    expect(context.actors.rows.get(keyOf('org-1', 'agent', 'agent-2'))?.listed).toBe(false);
    expect(context.actors.rows.get(keyOf('org-1', 'agent', 'agent-2'))?.status).toBe('inactive');
  });

  test('reacts to archive, restore, deletion and membership removal without deleting rows', async () => {
    const context = createMemoryActorDirectory();
    context.agents.items = [agentRecord({ id: 'agent-1', name: 'Coder' })];
    context.memberships.items = [membership('user-1', 'org-1')];
    context.users.items.set('user-1', userRecord({ id: 'user-1', login: 'anna' }));
    await context.directory.reconcileOrg('org-1');

    await context.agents.update('org-1', 'agent-1', { status: 'archived' });
    await context.directory.reconcileOrg('org-1');
    expect(context.actors.rows.get(keyOf('org-1', 'agent', 'agent-1'))?.status).toBe('inactive');

    await context.agents.update('org-1', 'agent-1', { status: 'active' });
    await context.directory.reconcileOrg('org-1');
    expect(context.actors.rows.get(keyOf('org-1', 'agent', 'agent-1'))?.status).toBe('active');

    await context.agents.delete('org-1', 'agent-1');
    await context.directory.reconcileOrg('org-1');
    expect(context.actors.rows.get(keyOf('org-1', 'agent', 'agent-1'))?.status).toBe('departed');

    await context.memberships.remove('user-1', 'org-1');
    await context.directory.reconcileOrg('org-1');
    expect(context.actors.rows.get(keyOf('org-1', 'user', 'user-1'))?.status).toBe('departed');
    expect(context.actors.rows.size).toBe(2);

    context.memberships.items = [membership('user-1', 'org-1')];
    await context.directory.reconcileOrg('org-1');
    expect(context.actors.rows.get(keyOf('org-1', 'user', 'user-1'))?.status).toBe('active');
    expect(context.actors.rows.size).toBe(2);
  });

  test('a removed member cannot self-reactivate by resolving the current actor', async () => {
    const context = createMemoryActorDirectory();
    context.memberships.items = [membership('user-1', 'org-1')];
    context.users.items.set('user-1', userRecord({ id: 'user-1', login: 'anna' }));
    await context.directory.reconcileOrg('org-1');

    await context.memberships.remove('user-1', 'org-1');
    expect(await context.directory.ensureUserActor('org-1', 'user-1')).toBeNull();
    expect(context.actors.rows.get(keyOf('org-1', 'user', 'user-1'))?.status).toBe('departed');
    expect(await context.directory.ensureUserActor('org-1', 'user-1')).toBeNull();
    expect(context.actors.rows.get(keyOf('org-1', 'user', 'user-1'))?.status).toBe('departed');

    context.memberships.items = [membership('user-1', 'org-1')];
    const actor = await context.directory.ensureUserActor('org-1', 'user-1');
    expect(actor?.status).toBe('active');
    expect(context.actors.rows.size).toBe(1);
  });
});
