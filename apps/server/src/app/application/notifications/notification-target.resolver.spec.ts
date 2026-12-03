import { describe, expect, test } from 'bun:test';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { MembershipRecord } from '../../domain/identity/membership-repository.port.ts';
import type { UserRecord } from '../../domain/identity/user-repository.port.ts';
import { NotificationTargetUnresolved } from '../../domain/notifications/notification.error.ts';
import { notificationTargetHarness } from './notification-target.fixture.ts';

const ORG = 'org-1';
const NOW = '2026-12-03T00:00:00.000Z';

function userRecord(id: string, name: string): UserRecord {
  return {
    id,
    login: id,
    name,
    avatar: null,
    color: null,
    passwordHash: 'hash',
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function agentRecord(id: string, name: string): AgentRecord {
  return {
    id,
    orgId: ORG,
    name,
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
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function membership(userId: string, capabilities: string[]): MembershipRecord {
  return { userId, orgId: ORG, capabilities, updatedAt: NOW };
}

async function addUser(
  harness: ReturnType<typeof notificationTargetHarness>,
  id: string,
  capabilities: string[],
): Promise<string> {
  harness.users.items.set(id, userRecord(id, id));
  harness.memberships.items.push(membership(id, capabilities));
  const actor = await harness.directory.ensureUserActor(ORG, id);
  if (actor === null) {
    throw new Error('user actor missing');
  }
  return actor.id;
}

describe('NotificationTargetResolver', () => {
  test('an empty target is an org notice', async () => {
    const harness = notificationTargetHarness();
    await expect(harness.resolver.resolve(ORG, {})).resolves.toEqual({
      actorIds: [],
      orgNotice: true,
    });
  });

  test('an actor target resolves only an active actor', async () => {
    const harness = notificationTargetHarness();
    const alice = await addUser(harness, 'alice', ['desk.read']);
    await expect(harness.resolver.resolve(ORG, { actorId: alice })).resolves.toEqual({
      actorIds: [alice],
      orgNotice: false,
    });
    await expect(harness.resolver.resolve(ORG, { actorId: 'missing' })).rejects.toThrow(
      /actor not found/,
    );
    await harness.actors.update(ORG, alice, { status: 'departed' });
    await expect(harness.resolver.resolve(ORG, { actorId: alice })).rejects.toThrow(/departed/);
  });

  test('a department lead falls back to an active person deputy', async () => {
    const harness = notificationTargetHarness();
    harness.agents.items = [agentRecord('agent-1', 'Agent lead')];
    const lead = await harness.directory.ensureAgentActor(ORG, 'agent-1');
    const deputy = await addUser(harness, 'deputy', ['desk.read']);
    harness.departments.items.push({
      id: 'dep-1',
      orgId: ORG,
      name: 'Platform',
      kind: 'department',
      description: '',
      parentId: null,
      createdAt: NOW,
      updatedAt: NOW,
    });
    harness.departmentMembers.items.push(
      {
        orgId: ORG,
        departmentId: 'dep-1',
        actorId: lead?.id ?? '',
        role: 'lead',
        isPrimary: false,
        joinedAt: NOW,
      },
      {
        orgId: ORG,
        departmentId: 'dep-1',
        actorId: deputy,
        role: 'deputy',
        isPrimary: true,
        joinedAt: NOW,
      },
    );
    await expect(
      harness.resolver.resolve(ORG, {
        departmentId: 'dep-1',
        targetKind: 'department-lead',
      }),
    ).resolves.toEqual({ actorIds: [deputy], orgNotice: false });
  });

  test('an unresolved department lead names the Structure fix', async () => {
    const harness = notificationTargetHarness();
    harness.departments.items.push({
      id: 'dep-1',
      orgId: ORG,
      name: 'Platform',
      kind: 'department',
      description: '',
      parentId: null,
      createdAt: NOW,
      updatedAt: NOW,
    });
    await expect(
      harness.resolver.resolve(ORG, {
        departmentId: 'dep-1',
        targetKind: 'department-lead',
      }),
    ).rejects.toThrow(/Settings → Organization → Structure/);
  });

  test('department members resolve only active people', async () => {
    const harness = notificationTargetHarness();
    const alice = await addUser(harness, 'alice', ['desk.read']);
    const bob = await addUser(harness, 'bob', ['desk.read']);
    harness.agents.items = [agentRecord('agent-1', 'Agent')];
    const agent = await harness.directory.ensureAgentActor(ORG, 'agent-1');
    harness.departments.items.push({
      id: 'dep-1',
      orgId: ORG,
      name: 'Platform',
      kind: 'department',
      description: '',
      parentId: null,
      createdAt: NOW,
      updatedAt: NOW,
    });
    for (const actorId of [alice, bob, agent?.id ?? '']) {
      harness.departmentMembers.items.push({
        orgId: ORG,
        departmentId: 'dep-1',
        actorId,
        role: 'member',
        isPrimary: false,
        joinedAt: NOW,
      });
    }
    const resolved = await harness.resolver.resolve(ORG, {
      departmentId: 'dep-1',
      targetKind: 'department-members',
    });
    expect(resolved.actorIds.sort()).toEqual([alice, bob].sort());
  });

  test('org-role owner and admin resolve from live capability memberships', async () => {
    const harness = notificationTargetHarness();
    const owner = await addUser(harness, 'owner', ['org.delete', 'org.update']);
    const admin = await addUser(harness, 'admin', ['org.update']);
    await addUser(harness, 'viewer', ['desk.read']);
    await expect(
      harness.resolver.resolve(ORG, { targetKind: 'org-role', role: 'owner' }),
    ).resolves.toEqual({ actorIds: [owner], orgNotice: false });
    await expect(
      harness.resolver.resolve(ORG, { targetKind: 'org-role', role: 'admin' }),
    ).resolves.toEqual({ actorIds: [owner, admin], orgNotice: false });
  });

  test('an unresolved org role names the Members fix', async () => {
    const harness = notificationTargetHarness();
    await addUser(harness, 'viewer', ['desk.read']);
    await expect(
      harness.resolver.resolve(ORG, { targetKind: 'org-role', role: 'owner' }),
    ).rejects.toThrow(/Settings → Members/);
  });

  test('an invalid target shape is rejected with the accepted shapes', async () => {
    const harness = notificationTargetHarness();
    await expect(harness.resolver.resolve(ORG, { channel: 'email' })).rejects.toBeInstanceOf(
      NotificationTargetUnresolved,
    );
  });
});
