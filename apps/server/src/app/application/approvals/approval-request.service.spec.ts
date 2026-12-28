import { describe, expect, test } from 'bun:test';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type {
  ApprovalRecord,
  ApprovalRequestDraft,
  ApprovalRequestInput,
  ApprovalStatus,
} from '../../domain/approval/approval.ts';
import { ApprovalEventsPort } from '../../domain/approval/approval-events.port.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import type { RunAttributionRecord } from '../../domain/thread/run-lifecycle-reader.port.ts';
import { RunLifecycleReaderPort } from '../../domain/thread/run-lifecycle-reader.port.ts';
import {
  type NotificationTargetHarness,
  notificationTargetHarness,
} from '../notifications/notification-target.fixture.ts';
import { ApprovalAuthorityService } from './approval-authority.service.ts';
import { silentLogger } from './approval-fakes.ts';
import { ApprovalRequestService } from './approval-request.service.ts';
import { ApprovalTargetResolver } from './approval-target.resolver.ts';

const ORG = 'org-1';
const NOW = '2026-12-03T00:00:00.000Z';

class FakeRuns extends RunLifecycleReaderPort {
  rows = new Map<string, RunAttributionRecord>();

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

class RequestStore extends ApprovalStorePort {
  readonly rows = new Map<string, ApprovalRecord>();

  async request(
    _orgId: string,
    input: ApprovalRequestInput,
  ): Promise<{ id: string; created: boolean }> {
    for (const row of this.rows.values()) {
      if (row.runId === input.runId && row.interruptId === input.interruptId) {
        return { id: row.id, created: false };
      }
    }
    const id = crypto.randomUUID();
    this.rows.set(id, {
      id,
      runId: input.runId,
      agentId: input.agentId,
      threadId: input.threadId,
      interruptId: input.interruptId,
      kind: input.kind,
      question: input.question,
      options: input.options,
      context: input.context,
      status: 'pending',
      targetActorId: input.targetActorId,
      decidedBy: null,
      decidedByActorId: null,
      decidedAt: null,
      decisionSeq: 0,
      resumeState: 'pending',
      createdAt: new Date().toISOString(),
      archivedAt: null,
    });
    return { id, created: true };
  }

  async decide(): Promise<{ winner: boolean; status: ApprovalStatus }> {
    throw new Error('not used');
  }

  async list(): Promise<ApprovalRecord[]> {
    return [];
  }

  async get(_orgId: string, approvalId: string): Promise<ApprovalRecord | null> {
    return this.rows.get(approvalId) ?? null;
  }

  async getByRunInterrupt(): Promise<ApprovalRecord | null> {
    return null;
  }

  async markRunCancelled(): Promise<ApprovalRecord[]> {
    return [];
  }

  async listResumable(): Promise<ApprovalRecord[]> {
    return [];
  }

  async markResumeApplied(): Promise<ApprovalRecord | null> {
    return null;
  }

  async markResumeCancelled(): Promise<ApprovalRecord | null> {
    return null;
  }

  async setArchived(): Promise<null> {
    return null;
  }
}

class RecordingEvents extends ApprovalEventsPort {
  readonly emitted: string[] = [];

  subscribe(): () => void {
    return () => {};
  }

  emit(_orgId: string, event: { type: string }): void {
    this.emitted.push(event.type);
  }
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
): Promise<string> {
  harness.users.items.set(id, {
    id,
    login: id,
    name: id,
    avatar: null,
    color: null,
    passwordHash: 'hash',
    createdAt: NOW,
    updatedAt: NOW,
    isHostAdmin: false,
  });
  harness.memberships.items.push({ userId: id, orgId: ORG, capabilities, updatedAt: NOW });
  const actor = await harness.directory.ensureUserActor(ORG, id);
  if (actor === null) {
    throw new Error(`actor missing for ${id}`);
  }
  return actor.id;
}

async function setup() {
  const env = notificationTargetHarness();
  const starter = await addUser(env, 'starter', ['desk.read', 'desk.write']);
  await addUser(env, 'owner', ['desk.read', 'org.delete']);
  env.agents.items.push(agentRecord(null));
  const authority = new ApprovalAuthorityService(
    env.actors,
    env.agents,
    env.departments,
    env.departmentMembers,
    env.memberships,
  );
  const runs = new FakeRuns();
  const resolver = new ApprovalTargetResolver(
    authority,
    runs,
    env.users,
    env.memberships,
    silentLogger(),
  );
  const store = new RequestStore();
  const events = new RecordingEvents();
  const service = new ApprovalRequestService(store, events, resolver);
  return { env, starter, runs, store, events, service };
}

function draft(runId: string): ApprovalRequestDraft {
  return {
    runId,
    agentId: 'agent-1',
    threadId: null,
    interruptId: 'perm/1/0',
    kind: 'tool',
    question: 'allow?',
    options: ['approve', 'deny'],
    context: { source: 'permission' },
  };
}

describe('ApprovalRequestService', () => {
  test('stores the resolved target and publishes exactly one requested frame', async () => {
    const env = await setup();
    env.runs.rows.set(`${ORG}:run-1`, {
      runId: 'run-1',
      agentId: 'agent-1',
      startedByUserId: 'starter',
    });
    const first = await env.service.request(ORG, {
      ...draft('run-1'),
      options: [...draft('run-1').options],
    });
    const second = await env.service.request(ORG, {
      ...draft('run-1'),
      options: [...draft('run-1').options],
    });
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.approval.id).toBe(first.approval.id);
    expect(first.approval.targetActorId).toBe(env.starter);
    expect(env.events.emitted).toEqual(['requested']);
    expect(env.store.rows.size).toBe(1);
  });
});
