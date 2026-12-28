import { describe, expect, test } from 'bun:test';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { ApprovalForbidden } from '../../domain/approval/approval.error.ts';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import {
  type NotificationTargetHarness,
  notificationTargetHarness,
} from '../notifications/notification-target.fixture.ts';
import { ApprovalAuthorityService } from './approval-authority.service.ts';

const ORG = 'org-1';
const NOW = '2026-12-03T00:00:00.000Z';

function userRecord(id: string, createdAt: string = NOW) {
  return {
    id,
    login: id,
    name: id,
    avatar: null,
    color: null,
    passwordHash: 'hash',
    createdAt,
    updatedAt: NOW,
    isHostAdmin: false,
  };
}

function agentRecord(ownerActorId: string | null): AgentRecord {
  return {
    id: 'agent-1',
    orgId: ORG,
    name: 'Coder',
    role: 'coder',
    instructions: '',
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
    config: {},
    hooks: [],
    createdAt: NOW,
    updatedAt: NOW,
  };
}

async function addUser(
  harness: NotificationTargetHarness,
  id: string,
  capabilities: string[],
  createdAt: string = NOW,
): Promise<string> {
  harness.users.items.set(id, userRecord(id, createdAt));
  harness.memberships.items.push({ userId: id, orgId: ORG, capabilities, updatedAt: NOW });
  const actor = await harness.directory.ensureUserActor(ORG, id);
  if (actor === null) {
    throw new Error(`actor missing for ${id}`);
  }
  return actor.id;
}

function approval(overrides: Partial<ApprovalRecord> = {}): ApprovalRecord {
  return {
    id: 'approval-1',
    runId: 'run-1',
    agentId: 'agent-1',
    threadId: null,
    interruptId: 'int-1',
    kind: 'tool',
    question: 'allow?',
    options: ['approve', 'deny'],
    context: { source: 'permission' },
    status: 'pending',
    targetActorId: null,
    decidedBy: null,
    decidedByActorId: null,
    decidedAt: null,
    decisionSeq: 0,
    resumeState: 'pending',
    createdAt: NOW,
    ...overrides,
    archivedAt: overrides.archivedAt ?? null,
  };
}

async function setup() {
  const harness = notificationTargetHarness();
  const starter = await addUser(harness, 'starter', ['desk.read', 'desk.write']);
  const owner = await addUser(harness, 'owner', ['desk.read', 'org.update', 'org.delete']);
  const agentOwner = await addUser(harness, 'agent-owner', ['desk.read']);
  const lead = await addUser(harness, 'lead', ['desk.read']);
  const deputy = await addUser(harness, 'deputy', ['desk.read']);
  const stranger = await addUser(harness, 'stranger', ['desk.read']);
  const viewer = await addUser(harness, 'viewer', ['org.read']);
  harness.agents.items.push(agentRecord(agentOwner));
  const agentActor = await harness.directory.ensureAgentActor(ORG, 'agent-1');
  if (agentActor === null) {
    throw new Error('agent actor missing');
  }
  harness.departments.items.push({
    id: 'unit-1',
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
      departmentId: 'unit-1',
      actorId: agentActor.id,
      role: 'member',
      isPrimary: true,
      joinedAt: NOW,
    },
    {
      orgId: ORG,
      departmentId: 'unit-1',
      actorId: lead,
      role: 'lead',
      isPrimary: false,
      joinedAt: NOW,
    },
    {
      orgId: ORG,
      departmentId: 'unit-1',
      actorId: deputy,
      role: 'deputy',
      isPrimary: false,
      joinedAt: NOW,
    },
  );
  const authority = new ApprovalAuthorityService(
    harness.actors,
    harness.agents,
    harness.departments,
    harness.departmentMembers,
    harness.memberships,
  );
  const actorOf = async (id: string) => {
    const actor = await harness.actors.findById(ORG, id);
    if (actor === null) {
      throw new Error(`actor missing: ${id}`);
    }
    return actor;
  };
  return {
    harness,
    authority,
    actorOf,
    starter,
    owner,
    agentOwner,
    lead,
    deputy,
    stranger,
    viewer,
    agentActor: agentActor.id,
  };
}

describe('ApprovalAuthorityService', () => {
  test('the target decides', async () => {
    const env = await setup();
    const row = approval({ targetActorId: env.starter });
    expect(await env.authority.canDecide(ORG, await env.actorOf(env.starter), row)).toBe(true);
    expect(await env.authority.canDecide(ORG, await env.actorOf(env.stranger), row)).toBe(false);
  });

  test('the requesting agent owner decides', async () => {
    const env = await setup();
    const row = approval({ targetActorId: env.starter });
    expect(await env.authority.canDecide(ORG, await env.actorOf(env.agentOwner), row)).toBe(true);
  });

  test('accountable lead and deputy in the agent chain decide', async () => {
    const env = await setup();
    const row = approval({ targetActorId: env.stranger });
    expect(await env.authority.canDecide(ORG, await env.actorOf(env.lead), row)).toBe(true);
    expect(await env.authority.canDecide(ORG, await env.actorOf(env.deputy), row)).toBe(true);
  });

  test('an org.update holder decides any approval', async () => {
    const env = await setup();
    const row = approval({ targetActorId: env.stranger });
    expect(await env.authority.canDecide(ORG, await env.actorOf(env.owner), row)).toBe(true);
  });

  test('a legacy NULL target stays decidable by desk.write, not by a viewer', async () => {
    const env = await setup();
    const row = approval({ targetActorId: null });
    expect(await env.authority.canDecide(ORG, await env.actorOf(env.starter), row)).toBe(true);
    expect(await env.authority.canDecide(ORG, await env.actorOf(env.viewer), row)).toBe(false);
  });

  test('agents never decide', async () => {
    const env = await setup();
    const row = approval({ targetActorId: env.agentActor });
    expect(await env.authority.canDecide(ORG, await env.actorOf(env.agentActor), row)).toBe(false);
    await expect(
      env.authority.requireDecisionActor(ORG, { kind: 'agent', refId: 'agent-1' }, row),
    ).rejects.toBeInstanceOf(ApprovalForbidden);
  });

  test('an inactive target is not eligible', async () => {
    const env = await setup();
    const row = approval({ targetActorId: env.starter });
    await env.harness.actors.update(ORG, env.starter, { status: 'inactive' });
    expect(await env.authority.canDecide(ORG, await env.actorOf(env.starter), row)).toBe(false);
  });
});
