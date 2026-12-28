import { describe, expect, test } from 'bun:test';
import { NOTIFICATION_PUSH_CHANNEL } from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { NotificationRecord } from '../../domain/notifications/notification.ts';
import type { NotificationDeliveryQueueEntry } from '../../domain/notifications/notification-delivery.ts';
import type { NotificationPreferenceRecord } from '../../domain/notifications/notification-preference.ts';
import type { PushSubscriptionRecord } from '../../domain/notifications/push-subscription.ts';
import { NotificationDeliveryService } from './notification-delivery.service.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';

function makeActor(
  id: string,
  status: 'active' | 'departed',
  kind: 'user' | 'agent' = 'user',
): ActorRecord {
  return {
    id,
    orgId: ORG,
    kind,
    refId: id,
    displayName: id,
    handle: id,
    avatar: null,
    color: null,
    status,
    listed: true,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function makeNotification(recipientActorId: string | null): NotificationRecord {
  return {
    id: 'notif-1',
    orgId: ORG,
    channel: 'inbox',
    title: 'Mentioned in thread',
    text: 'Please review',
    fields: [],
    readAt: null,
    createdAt: NOW,
    instanceId: null,
    recipientActorId,
    kind: 'mention',
    sourceKind: 'thread',
    sourceId: 'thread-1',
    deliveredAt: null,
    archivedAt: null,
  };
}

function buildService(actors: Map<string, ActorRecord>) {
  const enqueued: NotificationDeliveryQueueEntry[] = [];
  const preferenceLookups: string[] = [];

  const service = new NotificationDeliveryService(
    {
      listForActor: async (
        _orgId: string,
        actorId: string,
      ): Promise<NotificationPreferenceRecord[]> => {
        preferenceLookups.push(actorId);
        return [
          {
            orgId: ORG,
            actorId,
            channel: NOTIFICATION_PUSH_CHANNEL,
            enabledKinds: ['mention', 'approval', 'system'],
            config: {},
            updatedAt: NOW,
          },
          {
            orgId: ORG,
            actorId,
            channel: 'telegram-user',
            enabledKinds: ['mention', 'approval', 'system'],
            config: { chatId: `chat-${actorId}` },
            updatedAt: NOW,
          },
        ];
      },
    } as never,
    {
      listForActor: async (_orgId: string, actorId: string): Promise<PushSubscriptionRecord[]> => [
        {
          orgId: ORG,
          id: `sub-${actorId}`,
          actorId,
          endpoint: `https://push.example/${actorId}`,
          p256dh: 'p256dh',
          auth: 'auth',
          expirationTime: null,
          deviceLabel: null,
          createdAt: NOW,
          updatedAt: NOW,
          rotateTokenHash: null,
        },
      ],
    } as never,
    {
      enqueue: async (_orgId: string, entries: readonly NotificationDeliveryQueueEntry[]) => {
        enqueued.push(...entries);
      },
    } as never,
    {
      findById: async (_orgId: string, actorId: string) => actors.get(actorId) ?? null,
      listAll: async () => [...actors.values()],
    } as never,
    {
      child: () => ({ warn: () => {}, info: () => {}, error: () => {}, debug: () => {} }),
    } as never,
  );

  return { service, enqueued, preferenceLookups };
}

describe('NotificationDeliveryService', () => {
  test('skips enqueueing direct notifications for departed, missing, or agent actors', async () => {
    const actors = new Map<string, ActorRecord>([
      ['actor-departed', makeActor('actor-departed', 'departed')],
      ['actor-agent', makeActor('actor-agent', 'active', 'agent')],
    ]);
    const { service, enqueued, preferenceLookups } = buildService(actors);

    await service.enqueue(ORG, makeNotification('actor-departed'));
    await service.enqueue(ORG, makeNotification('actor-missing'));
    await service.enqueue(ORG, makeNotification('actor-agent'));

    expect(enqueued).toEqual([]);
    expect(preferenceLookups).toEqual([]);
  });

  test('enqueues direct notifications for active persons', async () => {
    const actors = new Map<string, ActorRecord>([
      ['actor-active', makeActor('actor-active', 'active')],
    ]);
    const { service, enqueued } = buildService(actors);

    await service.enqueue(ORG, makeNotification('actor-active'));

    expect(enqueued.map((entry) => ({ actorId: entry.actorId, channel: entry.channel }))).toEqual([
      { actorId: 'actor-active', channel: NOTIFICATION_PUSH_CHANNEL },
      { actorId: 'actor-active', channel: 'telegram-user' },
    ]);
  });

  test('enqueueApproval skips departed and missing actors while enqueueing active persons', async () => {
    const actors = new Map<string, ActorRecord>([
      ['actor-departed', makeActor('actor-departed', 'departed')],
      ['actor-active', makeActor('actor-active', 'active')],
    ]);
    const { service, enqueued } = buildService(actors);

    await service.enqueueApproval(ORG, {
      approvalId: 'approval-1',
      title: 'Approve command',
      text: 'Run deploy',
      createdAt: NOW,
      recipientActorIds: ['actor-departed', 'actor-missing', 'actor-active'],
    });

    expect(enqueued.map((entry) => ({ actorId: entry.actorId, channel: entry.channel }))).toEqual([
      { actorId: 'actor-active', channel: NOTIFICATION_PUSH_CHANNEL },
      { actorId: 'actor-active', channel: 'telegram-user' },
    ]);
  });

  test('org notices enqueue only for active user actors', async () => {
    const actors = new Map<string, ActorRecord>([
      ['actor-departed', makeActor('actor-departed', 'departed')],
      ['actor-agent', makeActor('actor-agent', 'active', 'agent')],
      ['actor-active', makeActor('actor-active', 'active')],
    ]);
    const { service, enqueued } = buildService(actors);

    await service.enqueue(ORG, makeNotification(null));

    expect(enqueued.map((entry) => ({ actorId: entry.actorId, channel: entry.channel }))).toEqual([
      { actorId: 'actor-active', channel: NOTIFICATION_PUSH_CHANNEL },
      { actorId: 'actor-active', channel: 'telegram-user' },
    ]);
  });
});
