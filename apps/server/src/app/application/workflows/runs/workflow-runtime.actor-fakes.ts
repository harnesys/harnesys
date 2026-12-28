import type { ActorRef, NotificationField, NotificationSourceKind } from '@harnesys/contracts';
import type { ActorRecord } from '../../../domain/actor/actor.ts';
import type { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import type { MembershipRepository } from '../../../domain/identity/membership-repository.port.ts';
import type { WorkflowIssueActorsPort } from '../../../domain/workflow/run/workflow-issue-actors.port.ts';
import { ActorDirectory } from '../../actors/actor-directory.ts';
import { WorkflowNotificationService } from '../notifications/workflow-notification.service.ts';
import { WorkflowRecipientResolver } from '../notifications/workflow-recipient-resolver.ts';
import { WorkflowActorResolver } from './workflow-actor.resolver.ts';
import { nullLogger } from './workflow-runtime.fakes.ts';

const ACTOR_ID = '00000000-0000-4000-8000-0000000000a1';

function actorRecord(
  orgId: string,
  kind: 'user' | 'agent',
  id: string,
  refId: string,
  name: string,
): ActorRecord {
  return {
    id,
    orgId,
    kind,
    refId,
    displayName: name,
    handle: null,
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

class FakeActorDirectory extends ActorDirectory {
  constructor(
    private readonly fakeActor: ActorRecord,
    actors: ActorDirectoryPort,
    memberships: MembershipRepository,
  ) {
    super(
      actors,
      {
        list: async () => [],
        findById: async () => undefined,
        findByName: async () => undefined,
        insert: async (rec) => rec,
        update: async () => {
          throw new Error('not supported in runtime tests');
        },
        delete: async () => {},
      },
      memberships,
      {
        insert: async () => {},
        findByLogin: async () => null,
        findById: async () => null,
        findByIds: async () => [],
        updatePasswordHash: async () => {},
        updateProfile: async () => {},
        count: async () => 0,
        upsertSync: async () => {},
      },
      nullLogger(),
    );
  }

  override async ensureUserActor(_orgId: string, _userId: string): Promise<ActorRecord> {
    return this.fakeActor;
  }
}

export function createRuntimeActorMocks(orgId: string, userId: string) {
  const actor = actorRecord(orgId, 'user', ACTOR_ID, userId, 'User One');
  const actorRef: ActorRef = {
    id: actor.id,
    kind: 'user',
    displayName: actor.displayName,
    handle: null,
    avatar: null,
    color: null,
    status: 'active',
  };
  const actorPort: ActorDirectoryPort = {
    findById: async (_orgId: string, id: string) => (id === actor.id ? actor : null),
    findByRef: async () => actor,
    list: async () => [actor],
    listAll: async () => [actor],
    listUnitsByActorIds: async () => [],
    listAgentOwners: async () => [],
    create: async () => actor,
    update: async () => actor,
    markSeen: async () => {},
  };
  const membership = {
    userId,
    orgId,
    capabilities: ['org.update', 'org.delete'],
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  const membershipRepo: MembershipRepository = {
    upsert: async () => {},
    upsertSync: async () => {},
    findByUserAndOrg: async () => membership,
    listByUser: async () => [membership],
    listByOrg: async () => [membership],
    remove: async () => {},
  };
  const issueActors: WorkflowIssueActorsPort = {
    lookup: async () => ({ assigneeActorId: 'actor-assignee', authorActorId: 'actor-author' }),
  };
  const appActorDirectory = new FakeActorDirectory(actor, actorPort, membershipRepo);
  const actorsResolver = new WorkflowActorResolver(appActorDirectory, actorPort);
  const sinkCalls: Array<{
    title: string;
    recipientActorIds: readonly string[];
    dedupeKey?: string;
    sourceKind: NotificationSourceKind;
    sourceId: string;
    fields: readonly NotificationField[];
  }> = [];
  const sink = {
    notify: async (input: {
      title: string;
      recipientActorIds: readonly string[];
      dedupeKey?: string;
      sourceKind: NotificationSourceKind;
      sourceId: string;
      fields?: readonly NotificationField[];
    }) => {
      sinkCalls.push({
        title: input.title,
        recipientActorIds: input.recipientActorIds,
        ...(input.dedupeKey === undefined ? {} : { dedupeKey: input.dedupeKey }),
        sourceKind: input.sourceKind,
        sourceId: input.sourceId,
        fields: input.fields ?? [],
      });
      return {
        delivered: input.recipientActorIds.length,
        duplicates: 0,
        failed: 0,
        truncated: false,
        orgNotice: false,
        notificationIds: input.recipientActorIds.map(() => crypto.randomUUID()),
      };
    },
  };
  const recipients = new WorkflowRecipientResolver(actorPort, membershipRepo, issueActors);
  const notifications = new WorkflowNotificationService(sink, recipients);
  return {
    actor,
    actorRef,
    actorPort,
    actorsResolver,
    sinkCalls,
    notifications,
  };
}
