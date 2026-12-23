import { describe, expect, test } from 'bun:test';
import type { ActorKind, ActorRef } from '@harnesys/contracts';
import type {
  ActorRecord,
  ActorUnitMembershipRecord,
  AgentOwnerLink,
} from '../../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import type { MembershipRecord } from '../../../domain/identity/membership-repository.port.ts';
import { MembershipRepository } from '../../../domain/identity/membership-repository.port.ts';
import type { WorkflowIssueActors } from '../../../domain/workflow/run/workflow-issue-actors.port.ts';
import { WorkflowIssueActorsPort } from '../../../domain/workflow/run/workflow-issue-actors.port.ts';
import type { WorkflowRunRecord } from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowRecipientResolver } from './workflow-recipient-resolver.ts';

const ORG_ID = 'org-1';

function makeActor(
  kind: 'user' | 'agent',
  id: string,
  refId: string,
  status: 'active' | 'departed' = 'active',
): ActorRecord {
  return {
    id,
    orgId: ORG_ID,
    kind,
    refId,
    displayName: id,
    handle: null,
    avatar: null,
    color: null,
    status,
    listed: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function actorRef(actor: ActorRecord): ActorRef {
  return {
    id: actor.id,
    kind: actor.kind,
    displayName: actor.displayName,
    handle: actor.handle,
    avatar: actor.avatar,
    color: actor.color,
    status: actor.status,
  };
}

interface TestIssue {
  assigneeActorId?: string;
  authorActorId?: string;
}

function makeRun(initiator: ActorRecord | null, issueId?: string): WorkflowRunRecord {
  return {
    id: 'run-1',
    orgId: ORG_ID,
    definitionId: 'workflow-1',
    versionId: 'version-1',
    currentAmendmentId: null,
    origin: 'api',
    ...(issueId === undefined ? {} : { originRef: { issueId } }),
    initiator: initiator === null ? null : actorRef(initiator),
    status: 'running',
    outcome: null,
    inputs: {},
    outputs: null,
    verdict: null,
    usage: {
      usd: 0,
      tokens: 0,
      steps: 0,
      agentCalls: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    },
    parentRunId: null,
    parentStepPath: null,
    idempotencyKey: null,
    leaseOwner: null,
    leaseExpiresAt: null,
    leaseEpoch: 0,
    stopReason: null,
    errorCode: null,
    error: null,
    waitingReason: null,
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    startedAt: null,
    settledAt: null,
  };
}

function setup(input: {
  actors: ActorRecord[];
  memberships?: Array<{ userId: string; capabilities: string[] }>;
  issues?: Record<string, TestIssue>;
}) {
  const actors = new Map(input.actors.map((actor) => [`${actor.orgId}:${actor.id}`, actor]));
  const byRef = new Map(
    input.actors.map((actor) => [`${actor.orgId}:${actor.kind}:${actor.refId}`, actor]),
  );
  const memberships: MembershipRecord[] = (input.memberships ?? []).map((membership) => ({
    userId: membership.userId,
    orgId: ORG_ID,
    capabilities: membership.capabilities,
    updatedAt: '2026-01-01T00:00:00.000Z',
  }));
  const actorPort = new TestActorDirectory(actors, byRef);
  const membershipRepo = new TestMembershipRepository(memberships);
  const issueActors = new TestIssueActors(input.issues ?? {});
  return {
    resolver: new WorkflowRecipientResolver(actorPort, membershipRepo, issueActors),
  };
}

class TestActorDirectory extends ActorDirectoryPort {
  constructor(
    private readonly byId: Map<string, ActorRecord>,
    private readonly byRef: Map<string, ActorRecord>,
  ) {
    super();
  }

  override async findById(orgId: string, actorId: string): Promise<ActorRecord | null> {
    return this.byId.get(`${orgId}:${actorId}`) ?? null;
  }

  override async findByRef(
    orgId: string,
    kind: ActorKind,
    refId: string,
  ): Promise<ActorRecord | null> {
    return this.byRef.get(`${orgId}:${kind}:${refId}`) ?? null;
  }

  override async list(): Promise<ActorRecord[]> {
    return [];
  }

  override async listAll(orgId: string): Promise<ActorRecord[]> {
    return [...this.byId.values()].filter((actor) => actor.orgId === orgId);
  }

  override async listUnitsByActorIds(): Promise<ActorUnitMembershipRecord[]> {
    return [];
  }

  override async listAgentOwners(): Promise<AgentOwnerLink[]> {
    return [];
  }

  override async create(): Promise<ActorRecord> {
    throw new Error('not used in resolver tests');
  }

  override async update(): Promise<ActorRecord | null> {
    return null;
  }

  override async markSeen(): Promise<void> {}
}

class TestMembershipRepository extends MembershipRepository {
  constructor(private readonly memberships: MembershipRecord[]) {
    super();
  }

  override async listByOrg(orgId: string): Promise<MembershipRecord[]> {
    return this.memberships.filter((membership) => membership.orgId === orgId);
  }

  override async upsert(): Promise<void> {}

  override async upsertSync(): Promise<void> {}

  override async findByUserAndOrg(): Promise<MembershipRecord | null> {
    return null;
  }

  override async listByUser(): Promise<MembershipRecord[]> {
    return [];
  }

  override async remove(): Promise<void> {}
}

class TestIssueActors extends WorkflowIssueActorsPort {
  constructor(private readonly issues: Record<string, TestIssue>) {
    super();
  }

  override async lookup(_orgId: string, issueId: string): Promise<WorkflowIssueActors | null> {
    const issue = this.issues[issueId];
    if (issue === undefined) {
      return null;
    }
    return {
      assigneeActorId: issue.assigneeActorId ?? null,
      authorActorId: issue.authorActorId ?? null,
    };
  }
}

const agent = makeActor('agent', 'actor-agent', 'agent-ref');
const owner = makeActor('user', 'actor-owner', 'user-owner');
const admin = makeActor('user', 'actor-admin', 'user-admin');
const plainUser = makeActor('user', 'actor-plain', 'user-plain');

describe('workflow recipient resolver', () => {
  test('no assignee with agent initiator notifies owner and admin users', async () => {
    const { resolver } = setup({
      actors: [agent, owner, admin, plainUser],
      memberships: [
        { userId: 'user-owner', capabilities: ['org.delete'] },
        { userId: 'user-admin', capabilities: ['org.update'] },
        { userId: 'user-plain', capabilities: ['desk.write'] },
      ],
    });
    expect(await resolver.resolveHumanAssignee(ORG_ID, makeRun(agent), null)).toEqual([
      owner.id,
      admin.id,
    ]);
  });

  test('initiator assignee with agent initiator falls back to owners and admins', async () => {
    const { resolver } = setup({
      actors: [agent, owner, admin, plainUser],
      memberships: [
        { userId: 'user-owner', capabilities: ['org.delete'] },
        { userId: 'user-admin', capabilities: ['org.update'] },
      ],
    });
    expect(
      await resolver.resolveHumanAssignee(ORG_ID, makeRun(agent), { initiator: true }),
    ).toEqual([owner.id, admin.id]);
  });

  test('explicit agent actorId is filtered out and falls back to owners', async () => {
    const { resolver } = setup({
      actors: [agent, owner, plainUser],
      memberships: [{ userId: 'user-owner', capabilities: ['org.delete'] }],
    });
    expect(
      await resolver.resolveHumanAssignee(ORG_ID, makeRun(agent), { actorIds: [agent.id] }),
    ).toEqual([owner.id]);
  });

  test('explicit active user actorIds are respected and non-users are dropped', async () => {
    const { resolver } = setup({
      actors: [agent, owner, plainUser],
      memberships: [{ userId: 'user-owner', capabilities: ['org.delete'] }],
    });
    expect(
      await resolver.resolveHumanAssignee(ORG_ID, makeRun(agent), {
        actorIds: [plainUser.id, agent.id, 'missing-actor'],
      }),
    ).toEqual([plainUser.id]);
  });

  test('orgRoles resolve only active users with the requested org capability', async () => {
    const departedOwner = makeActor('user', 'actor-departed-owner', 'user-departed', 'departed');
    const { resolver } = setup({
      actors: [owner, admin, plainUser, departedOwner, agent],
      memberships: [
        { userId: 'user-owner', capabilities: ['org.delete'] },
        { userId: 'user-admin', capabilities: ['org.update'] },
        { userId: 'user-plain', capabilities: ['desk.write'] },
        { userId: 'user-departed', capabilities: ['org.delete'] },
      ],
    });
    expect(
      await resolver.resolveHumanAssignee(ORG_ID, makeRun(agent), { orgRoles: ['owner'] }),
    ).toEqual([owner.id]);
    expect(
      await resolver.resolveHumanAssignee(ORG_ID, makeRun(agent), { orgRoles: ['admin'] }),
    ).toEqual([admin.id]);
  });

  test('falls back to any active user actor when no owner or admin exists', async () => {
    const departedUser = makeActor('user', 'actor-departed', 'user-departed', 'departed');
    const { resolver } = setup({
      actors: [agent, plainUser, departedUser, owner],
      memberships: [{ userId: 'user-plain', capabilities: ['desk.write'] }],
    });
    expect(await resolver.resolveHumanAssignee(ORG_ID, makeRun(agent), undefined)).toEqual([
      plainUser.id,
      owner.id,
    ]);
  });

  test('issue assignee and author targets only resolve active user actors', async () => {
    const { resolver } = setup({
      actors: [agent, owner, plainUser],
      memberships: [{ userId: 'user-owner', capabilities: ['org.delete'] }],
      issues: { 'issue-1': { assigneeActorId: agent.id, authorActorId: plainUser.id } },
    });
    expect(
      await resolver.resolveHumanAssignee(ORG_ID, makeRun(agent, 'issue-1'), {
        issueAssignee: true,
        issueAuthor: true,
      }),
    ).toEqual([plainUser.id]);
  });

  test('notify targets resolve active users and report unresolved explicit targets', async () => {
    const { resolver } = setup({
      actors: [agent, owner, plainUser],
      memberships: [{ userId: 'user-owner', capabilities: ['org.delete'] }],
    });
    expect(
      await resolver.resolveNotifyTargets(ORG_ID, makeRun(plainUser), [
        { kind: 'actor', actorId: agent.id },
        { kind: 'actor', actorId: owner.id },
        { kind: 'actor', actorId: 'missing-actor' },
        { kind: 'org-role', role: 'owner' },
        { kind: 'org-role', role: 'admin' },
        { kind: 'initiator' },
      ]),
    ).toEqual({
      actorIds: [owner.id, plainUser.id],
      unresolved: [
        { kind: 'actor', actorId: agent.id, reason: 'actor_not_user', blocking: true },
        { kind: 'actor', actorId: 'missing-actor', reason: 'actor_not_found', blocking: true },
        { kind: 'org-role', role: 'admin', reason: 'role_empty', blocking: true },
      ],
    });
  });

  test('run settled recipients use a user initiator and otherwise fall back to owners', async () => {
    const { resolver } = setup({
      actors: [agent, owner, plainUser],
      memberships: [{ userId: 'user-owner', capabilities: ['org.delete'] }],
    });
    expect(await resolver.resolveRunInitiatorOrLeaders(ORG_ID, makeRun(plainUser))).toEqual([
      plainUser.id,
    ]);
    expect(await resolver.resolveRunInitiatorOrLeaders(ORG_ID, makeRun(agent))).toEqual([owner.id]);
  });
});
