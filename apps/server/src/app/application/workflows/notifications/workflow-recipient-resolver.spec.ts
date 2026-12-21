import { describe, expect, test } from 'bun:test';
import type { ActorRef } from '@harnesys/contracts';
import type { ActorRecord } from '../../../domain/actor/actor.ts';
import type { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import type { MembershipRepository } from '../../../domain/identity/membership-repository.port.ts';
import type { WorkflowIssueActorsPort } from '../../../domain/workflow/run/workflow-issue-actors.port.ts';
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
  } as unknown as WorkflowRunRecord;
}

function setup(input: {
  actors: ActorRecord[];
  memberships?: Array<{ userId: string; capabilities: string[] }>;
  issues?: Record<string, { assigneeActorId?: string; authorActorId?: string }>;
}) {
  const actors = new Map(input.actors.map((actor) => [`${actor.orgId}:${actor.id}`, actor]));
  const byRef = new Map(
    input.actors.map((actor) => [`${actor.orgId}:${actor.kind}:${actor.refId}`, actor]),
  );
  const memberships = (input.memberships ?? []).map((membership) => ({
    userId: membership.userId,
    orgId: ORG_ID,
    capabilities: membership.capabilities,
    updatedAt: '2026-01-01T00:00:00.000Z',
  }));
  const actorPort = {
    findById: async (orgId: string, actorId: string) =>
      actors.get(`${orgId}:${actorId}`) ?? null,
    findByRef: async (orgId: string, kind: string, refId: string) =>
      byRef.get(`${orgId}:${kind}:${refId}`) ?? null,
    listAll: async (orgId: string) =>
      [...actors.values()].filter((actor) => actor.orgId === orgId),
  } as unknown as ActorDirectoryPort;
  const membershipRepo = {
    listByOrg: async (orgId: string) =>
      memberships.filter((membership) => membership.orgId === orgId),
  } as unknown as MembershipRepository;
  const issueActors = {
    lookup: async (_orgId: string, issueId: string) => input.issues?.[issueId] ?? null,
  } as unknown as WorkflowIssueActorsPort;
  return {
    resolver: new WorkflowRecipientResolver(actorPort, membershipRepo, issueActors),
  };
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

  test('notify targets drop agent actors and keep active users', async () => {
    const { resolver } = setup({
      actors: [agent, owner, plainUser],
      memberships: [{ userId: 'user-owner', capabilities: ['org.delete'] }],
    });
    expect(
      await resolver.resolveNotifyTargets(ORG_ID, makeRun(plainUser), [
        { kind: 'actor', actorId: agent.id },
        { kind: 'actor', actorId: owner.id },
        { kind: 'initiator' },
      ]),
    ).toEqual([owner.id, plainUser.id]);
  });

  test('run settled recipients use a user initiator and otherwise fall back to owners', async () => {
    const { resolver } = setup({
      actors: [agent, owner, plainUser],
      memberships: [{ userId: 'user-owner', capabilities: ['org.delete'] }],
    });
    expect(await resolver.resolveRunInitiatorOrLeaders(ORG_ID, makeRun(plainUser))).toEqual([
      plainUser.id,
    ]);
    expect(await resolver.resolveRunInitiatorOrLeaders(ORG_ID, makeRun(agent))).toEqual([
      owner.id,
    ]);
  });
});
