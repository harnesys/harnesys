import { describe, expect, test } from 'bun:test';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { RunAttributionRecord } from '../../domain/thread/run-lifecycle-reader.port.ts';
import { RunLifecycleReaderPort } from '../../domain/thread/run-lifecycle-reader.port.ts';
import {
  type NotificationTargetHarness,
  notificationTargetHarness,
} from '../notifications/notification-target.fixture.ts';
import { ApprovalAuthorityService } from './approval-authority.service.ts';
import { silentLogger } from './approval-fakes.ts';
import { ApprovalTargetResolver } from './approval-target.resolver.ts';

const ORG = 'org-1';
const NOW = '2026-12-03T00:00:00.000Z';

class FakeRuns extends RunLifecycleReaderPort {
  readonly rows = new Map<string, RunAttributionRecord>();

  async listByThread(): Promise<[]> {
    return [];
  }

  async listActiveByThreads(): Promise<[]> {
    return [];
  }

  async findAttribution(orgId: string, runId: string): Promise<RunAttributionRecord | null> {
    return this.rows.get(`${orgId}:${runId}`) ?? null;
  }
}

function userRecord(id: string, createdAt: string) {
  return {
    id,
    login: id,
    name: id,
    avatar: null,
    color: null,
    passwordHash: 'hash',
    createdAt,
    updatedAt: NOW,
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
    defaultRunDirectory: null,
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
  createdAt: string,
): Promise<string> {
  harness.users.items.set(id, userRecord(id, createdAt));
  harness.memberships.items.push({ userId: id, orgId: ORG, capabilities, updatedAt: NOW });
  const actor = await harness.directory.ensureUserActor(ORG, id);
  if (actor === null) {
    throw new Error(`actor missing for ${id}`);
  }
  return actor.id;
}

async function setup() {
  const harness = notificationTargetHarness();
  const starter = await addUser(harness, 'starter', ['desk.read'], '2026-01-02T00:00:00.000Z');
  const owner = await addUser(harness, 'owner', ['desk.read'], '2026-01-03T00:00:00.000Z');
  const lead = await addUser(harness, 'lead', ['desk.read'], '2026-01-04T00:00:00.000Z');
  const oldOwner = await addUser(
    harness,
    'old-owner',
    ['desk.read', 'org.delete'],
    '2026-01-01T00:00:00.000Z',
  );
  const newOwner = await addUser(
    harness,
    'new-owner',
    ['desk.read', 'org.delete'],
    '2026-01-05T00:00:00.000Z',
  );
  const writerOld = await addUser(
    harness,
    'writer-old',
    ['desk.read', 'desk.write'],
    '2026-01-06T00:00:00.000Z',
  );
  const writerNew = await addUser(
    harness,
    'writer-new',
    ['desk.read', 'desk.write'],
    '2026-01-07T00:00:00.000Z',
  );
  harness.agents.items.push(agentRecord(owner));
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
  );
  const authority = new ApprovalAuthorityService(
    harness.actors,
    harness.agents,
    harness.departments,
    harness.departmentMembers,
    harness.memberships,
  );
  const runs = new FakeRuns();
  const resolver = new ApprovalTargetResolver(
    authority,
    runs,
    harness.users,
    harness.memberships,
    silentLogger(),
  );
  return {
    harness,
    resolver,
    runs,
    starter,
    owner,
    lead,
    oldOwner,
    newOwner,
    writerOld,
    writerNew,
  };
}

describe('ApprovalTargetResolver', () => {
  test('prefers the active run starter over every fallback', async () => {
    const env = await setup();
    env.runs.rows.set(`${ORG}:run-1`, {
      runId: 'run-1',
      agentId: 'agent-1',
      startedByUserId: 'starter',
    });
    await expect(env.resolver.resolve(ORG, { runId: 'run-1', agentId: 'agent-1' })).resolves.toBe(
      env.starter,
    );
  });

  test('falls back to the agent owner when the starter is missing', async () => {
    const env = await setup();
    env.runs.rows.set(`${ORG}:run-1`, {
      runId: 'run-1',
      agentId: 'agent-1',
      startedByUserId: 'missing-user',
    });
    await expect(env.resolver.resolve(ORG, { runId: 'run-1', agentId: 'agent-1' })).resolves.toBe(
      env.owner,
    );
  });

  test('falls back to the accountable unit lead without an agent owner', async () => {
    const env = await setup();
    const agent = env.harness.agents.items.find((row) => row.id === 'agent-1');
    if (agent === undefined) {
      throw new Error('agent missing');
    }
    agent.ownerActorId = null;
    await expect(
      env.resolver.resolve(ORG, { runId: 'missing-run', agentId: 'agent-1' }),
    ).resolves.toBe(env.lead);
  });

  test('falls back to the oldest active org owner when no chain supplies a lead', async () => {
    const env = await setup();
    const agent = env.harness.agents.items.find((row) => row.id === 'agent-1');
    if (agent === undefined) {
      throw new Error('agent missing');
    }
    agent.ownerActorId = null;
    env.harness.departmentMembers.items = [];
    await expect(
      env.resolver.resolve(ORG, { runId: 'missing-run', agentId: 'agent-1' }),
    ).resolves.toBe(env.oldOwner);
    expect(env.oldOwner).not.toBe(env.newOwner);
  });

  test('falls back to the oldest active desk.write holder when no owner or chain exists', async () => {
    const env = await setup();
    const agent = env.harness.agents.items.find((row) => row.id === 'agent-1');
    if (agent === undefined) {
      throw new Error('agent missing');
    }
    agent.ownerActorId = null;
    env.harness.departmentMembers.items = [];
    await env.harness.actors.update(ORG, env.oldOwner, { status: 'inactive' });
    await env.harness.actors.update(ORG, env.newOwner, { status: 'inactive' });
    await expect(
      env.resolver.resolve(ORG, { runId: 'missing-run', agentId: 'agent-1' }),
    ).resolves.toBe(env.writerOld);
    expect(env.writerOld).not.toBe(env.writerNew);
  });

  test('returns null when no active desk.write person exists', async () => {
    const env = await setup();
    for (const actorId of [
      env.starter,
      env.owner,
      env.lead,
      env.oldOwner,
      env.newOwner,
      env.writerOld,
      env.writerNew,
    ]) {
      await env.harness.actors.update(ORG, actorId, { status: 'inactive' });
    }
    await expect(
      env.resolver.resolve(ORG, { runId: 'missing-run', agentId: 'agent-1' }),
    ).resolves.toBeNull();
  });
});
