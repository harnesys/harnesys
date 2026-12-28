import { afterEach, describe, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { NOTIFICATION_PUSH_CHANNEL } from '@harnesys/contracts';
import { RemoveMembershipUseCase } from '../../application/identity/remove-membership.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { FakeLayout } from '../addons/catalog/fake-layout.ts';
import { FakeLogger } from '../addons/families/testing/fakes.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { NotificationDeliveryQueueStore } from './notification-delivery-queue.store.ts';
import { NotificationPreferenceStore } from './notification-preference.store.ts';
import { PushSubscriptionStore } from './push-subscription.store.ts';

const ORG_A = 'org-a';
const ORG_B = 'org-b';
const NOW = '2026-01-01T00:00:00.000Z';
const PRINCIPAL = {
  kind: 'user',
  userId: 'owner-1',
  orgId: ORG_A,
  capabilities: ['member.manage'],
  isHostAdmin: false,
} as Principal;

async function seedActor(
  provider: SqlitePersistenceProvider,
  orgId: string,
  actorId: string,
): Promise<void> {
  const session = await provider.openOrg(orgId);
  await session.kysely
    .insertInto('actors')
    .values({
      id: actorId,
      org_id: orgId,
      kind: 'user',
      ref_id: actorId,
      display_name: actorId,
      handle: actorId,
      avatar: null,
      color: null,
      status: 'active',
      listed: 1,
      created_at: NOW,
      updated_at: NOW,
    })
    .execute();
}

async function seedNotificationState(
  stores: {
    subscriptions: PushSubscriptionStore;
    preferences: NotificationPreferenceStore;
    queue: NotificationDeliveryQueueStore;
  },
  orgId: string,
  actorId: string,
): Promise<void> {
  await stores.subscriptions.upsert(orgId, actorId, {
    endpoint: `https://push.example/${orgId}/${actorId}`,
    p256dh: 'p256dh-key',
    auth: 'auth-key',
    expirationTime: null,
    deviceLabel: 'Laptop',
    rotateTokenHash: `hash-${orgId}-${actorId}`,
  });
  await stores.preferences.upsert(orgId, actorId, {
    channel: NOTIFICATION_PUSH_CHANNEL,
    enabledKinds: ['mention', 'escalation', 'approval'],
    config: {},
  });
  await stores.preferences.upsert(orgId, actorId, {
    channel: 'telegram-user',
    enabledKinds: ['mention', 'escalation'],
    config: { chatId: `chat-${orgId}-${actorId}` },
  });
  await stores.queue.enqueue(orgId, [
    {
      notificationId: null,
      deliveryKey: `mention:${orgId}:${actorId}`,
      actorId,
      channel: NOTIFICATION_PUSH_CHANNEL,
      snapshot: {
        orgId,
        notificationId: `notif-${actorId}`,
        actorId,
        title: 'Mention',
        text: 'Check this',
        fields: [],
        kind: 'mention',
        sourceKind: 'thread',
        sourceId: 'thread-1',
        instanceId: null,
        createdAt: NOW,
      },
      nextAttemptAt: NOW,
    },
    {
      notificationId: null,
      deliveryKey: `escalation:${orgId}:${actorId}`,
      actorId,
      channel: 'telegram-user',
      snapshot: {
        orgId,
        notificationId: `notif-esc-${actorId}`,
        actorId,
        title: 'Escalation',
        text: 'Urgent',
        fields: [],
        kind: 'escalation',
        sourceKind: 'issue',
        sourceId: 'issue-1',
        instanceId: null,
        createdAt: NOW,
      },
      nextAttemptAt: NOW,
    },
  ]);
}

async function countQueueRows(
  provider: SqlitePersistenceProvider,
  orgId: string,
  actorId: string,
): Promise<number> {
  const session = await provider.openOrg(orgId);
  const rows = await session.kysely
    .selectFrom('notification_delivery_queue')
    .select('id')
    .where('org_id', '=', orgId)
    .where('actor_id', '=', actorId)
    .execute();
  return rows.length;
}

describe('RemoveMembershipUseCase notification store cleanup', () => {
  const layouts: FakeLayout[] = [];
  const providers: SqlitePersistenceProvider[] = [];

  afterEach(async () => {
    unbindOrgTransactions();
    for (const provider of providers.splice(0)) {
      await provider.onModuleDestroy();
    }
    for (const layout of layouts.splice(0)) {
      rmSync(layout.root, { recursive: true, force: true });
    }
  });

  test('deletes push subscriptions, notification preferences, and queued deliveries only for the removed member in that org', async () => {
    const layout = new FakeLayout();
    layouts.push(layout);
    const provider = new SqlitePersistenceProvider(layout);
    providers.push(provider);
    bindOrgTransactions(new OrgTransactionStore(provider, new RecordingLogger()));

    const subscriptions = new PushSubscriptionStore(provider);
    const preferences = new NotificationPreferenceStore(provider);
    const queue = new NotificationDeliveryQueueStore(provider, new FakeLogger());

    await seedActor(provider, ORG_A, 'actor-departing');
    await seedActor(provider, ORG_A, 'actor-active');
    await seedActor(provider, ORG_B, 'actor-departing');

    await seedNotificationState({ subscriptions, preferences, queue }, ORG_A, 'actor-departing');
    await seedNotificationState({ subscriptions, preferences, queue }, ORG_A, 'actor-active');
    await seedNotificationState({ subscriptions, preferences, queue }, ORG_B, 'actor-departing');

    const removeMembership = new RemoveMembershipUseCase(
      {
        findByUserAndOrg: async () => ({
          userId: 'user-departing',
          orgId: ORG_A,
          capabilities: [],
          updatedAt: NOW,
        }),
        listByOrg: async () => [],
        listByUser: async () => [
          { userId: 'user-departing', orgId: ORG_B, capabilities: [], updatedAt: NOW },
        ],
        remove: async () => {},
      } as never,
      { revokeUserFamilies: async () => {} } as never,
      { append: async () => {} } as never,
      { afterUserRemoval: async () => {} } as never,
      { findByRef: async () => ({ id: 'actor-departing', orgId: ORG_A }) } as never,
      { removeActor: async () => 0 } as never,
      { departActor: async () => ({ actorId: 'actor-departing', issueIds: [] }) } as never,
      {
        departActor: async () => ({
          actorId: 'actor-departing',
          threadIds: [],
          promotedThreadIds: [],
        }),
      } as never,
      {
        compute: async () => ({
          actorId: 'actor-departing',
          units: [],
          openAssignments: 0,
          ownedAgents: [],
          chatThreads: 0,
          ownedChatThreads: 0,
          escalationSteps: [],
        }),
      } as never,
      subscriptions,
      preferences,
      queue,
      new FakeLogger(),
    );

    await removeMembership.execute({
      principal: PRINCIPAL,
      orgId: ORG_A,
      userId: 'user-departing',
    });

    // Removed member in ORG_A has all notification state cleared.
    expect(await subscriptions.listForActor(ORG_A, 'actor-departing')).toHaveLength(0);
    expect(await preferences.listForActor(ORG_A, 'actor-departing')).toHaveLength(0);
    expect(await countQueueRows(provider, ORG_A, 'actor-departing')).toBe(0);

    // Other active member in ORG_A is unaffected.
    expect(await subscriptions.listForActor(ORG_A, 'actor-active')).toHaveLength(1);
    expect(await preferences.listForActor(ORG_A, 'actor-active')).toHaveLength(2);
    expect(await countQueueRows(provider, ORG_A, 'actor-active')).toBe(2);

    // Same actor id in ORG_B is unaffected.
    expect(await subscriptions.listForActor(ORG_B, 'actor-departing')).toHaveLength(1);
    expect(await preferences.listForActor(ORG_B, 'actor-departing')).toHaveLength(2);
    expect(await countQueueRows(provider, ORG_B, 'actor-departing')).toBe(2);
  });
});
