import { beforeEach, describe, expect, test } from 'bun:test';
import type { NotificationKind } from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { FeedDeliveryInput } from '../../domain/feeds/feed-delivery.port.ts';
import type { NotificationPreferenceRecord } from '../../domain/notifications/notification-preference.ts';
import { FakeLogger } from '../../infra/addons/families/testing/fakes.ts';
import {
  NullNotificationDeliveryEnqueuer,
  RecordingEvents,
  RecordingStore,
} from '../../infra/notifications/notification-dispatch.fixture.ts';
import { directTransactions } from '../../infra/persistence/transaction/org-transaction.fixture.ts';
import { NotificationService } from '../notifications/notification.service.ts';
import { CreateFeedUseCase } from './create-feed.use-case.ts';
import { FeedDeliveryService } from './feed-delivery.service.ts';
import { ALICE, BOB, MemoryFeedStore, ORG, RecordingNotifier } from './feeds.use-case.fakes.ts';
import { feedBody, ruleWith } from './feeds.use-case.fixtures.ts';
import { PublishFeedEntryUseCase } from './publish-feed-entry.use-case.ts';

const CREATED_AT = '2026-01-01T00:00:00.000Z';
const AGENT_ACTOR_ID = 'actor-agent-1';

function actor(
  id: string,
  kind: 'user' | 'agent',
  status: 'active' | 'departed' = 'active',
): ActorRecord {
  return {
    id,
    orgId: ORG,
    kind,
    refId: id,
    displayName: id,
    handle: null,
    avatar: null,
    color: null,
    status,
    listed: true,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  };
}

let store: MemoryFeedStore;
let notificationStore: RecordingStore;
let notifier: RecordingNotifier;
let createFeed: CreateFeedUseCase;
let publisher: PublishFeedEntryUseCase;
let actors: ActorRecord[];
let preferences: Map<string, NotificationPreferenceRecord[]>;
let service: FeedDeliveryService;

function feedPref(actorId: string, enabledKinds: NotificationKind[]): NotificationPreferenceRecord {
  return {
    orgId: ORG,
    actorId,
    channel: 'web-push',
    enabledKinds,
    config: {},
    updatedAt: CREATED_AT,
  };
}

beforeEach(() => {
  store = new MemoryFeedStore();
  notificationStore = new RecordingStore();
  notifier = new RecordingNotifier();
  createFeed = new CreateFeedUseCase(store, notifier);
  publisher = new PublishFeedEntryUseCase(store, notifier);
  actors = [
    actor(ALICE, 'user'),
    actor(BOB, 'user'),
    actor(AGENT_ACTOR_ID, 'agent'),
    actor('departed', 'user', 'departed'),
  ];
  preferences = new Map([
    [ALICE, [feedPref(ALICE, ['feed'])]],
    [BOB, [feedPref(BOB, ['feed'])]],
  ]);
  const notifications = new NotificationService(
    notificationStore,
    new RecordingEvents(),
    new FakeLogger(),
    directTransactions(),
    new NullNotificationDeliveryEnqueuer(),
  );
  service = new FeedDeliveryService(
    store,
    { listAll: async () => actors } as never,
    {
      listForActor: async (_orgId: string, actorId: string) => preferences.get(actorId) ?? [],
    } as never,
    notifications,
    new FakeLogger(),
  );
});

async function feed(visibility: 'org' | 'personal', owner?: string): Promise<string> {
  const created = await createFeed.execute({
    orgId: ORG,
    actorId: owner ?? ALICE,
    canWrite: true,
    canManageShared: true,
    body: feedBody(
      visibility,
      ruleWith({ eventTypes: ['issue.created', 'agent.post'] }),
      `Feed ${visibility}`,
    ),
  });
  return created.id;
}

describe('FeedDeliveryService', () => {
  test('notifies active subscribers with feed notifications enabled and skips hidden feeds', async () => {
    const feedId = await feed('org');
    await store.saveFeedPrefs(ORG, BOB, {
      orderedFeedIds: [],
      hiddenFeedIds: [feedId],
      updatedAt: CREATED_AT,
    });
    const posted = await publisher.execute({
      orgId: ORG,
      actorId: null,
      actorKind: 'system',
      actorLabel: 'System',
      eventType: 'issue.created',
      title: 'Issue created',
      body: 'Something broke',
    });
    expect(posted.deliveredFeedIds).toEqual([feedId]);
    const entry = await store.findEntry(ORG, posted.entryId);
    await service.entryPublished({
      orgId: ORG,
      entry: entry as NonNullable<typeof entry>,
      feeds: await store.listAllFeeds(ORG),
    });
    expect(notificationStore.appended).toHaveLength(1);
    expect(notificationStore.appended[0]?.orgId).toBe(ORG);
    expect(notificationStore.appended[0]?.input).toMatchObject({
      channel: 'inbox',
      kind: 'feed',
      sourceKind: 'feed',
      sourceId: posted.entryId,
      title: 'Issue created',
      text: 'Something broke',
      recipientActorId: ALICE,
      dedupeKey: `feed-entry:${posted.entryId}`,
    });
    expect(notificationStore.appended[0]?.input.fields).toContainEqual({
      label: 'Feed',
      value: 'Feed org',
      href: `/o/${ORG}/feed/${feedId}`,
    });
  });

  test('personal feed notifications link each recipient to their own feed', async () => {
    const aliceFeed = await feed('personal', ALICE);
    const bobFeed = await feed('personal', BOB);
    const posted = await publisher.execute({
      orgId: ORG,
      actorId: null,
      actorKind: 'system',
      actorLabel: 'System',
      eventType: 'issue.created',
      title: 'Personal issue',
    });
    expect(posted.deliveredFeedIds.toSorted()).toEqual([aliceFeed, bobFeed].toSorted());
    const entry = await store.findEntry(ORG, posted.entryId);
    await service.entryPublished({
      orgId: ORG,
      entry: entry as NonNullable<typeof entry>,
      feeds: await store.listAllFeeds(ORG),
    });
    const fieldsByActor = new Map(
      notificationStore.appended.map((row) => [row.input.recipientActorId, row.input.fields]),
    );
    expect(fieldsByActor.get(ALICE)).toContainEqual({
      label: 'Feed',
      value: 'Feed personal',
      href: `/o/${ORG}/feed/${aliceFeed}`,
    });
    expect(fieldsByActor.get(BOB)).toContainEqual({
      label: 'Feed',
      value: 'Feed personal',
      href: `/o/${ORG}/feed/${bobFeed}`,
    });
  });

  test('personal feed notifications go only to its owner and skip the user author', async () => {
    const personal = await feed('personal', BOB);
    const posted = await publisher.execute({
      orgId: ORG,
      actorId: BOB,
      actorKind: 'user',
      actorLabel: 'Bob',
      eventType: 'issue.created',
      title: 'Own issue',
      targetFeedIds: [personal],
    });
    const entry = await store.findEntry(ORG, posted.entryId);
    await service.entryPublished({
      orgId: ORG,
      entry: entry as NonNullable<typeof entry>,
      feeds: await store.listAllFeeds(ORG),
    });
    expect(notificationStore.appended).toHaveLength(0);
  });

  test('digest entries notify every active user with feed kind enabled even without matching feeds', async () => {
    actors.push(actor('carol', 'user'));
    preferences.set('carol', [feedPref('carol', ['approval'])]);
    await service.entryPublished({ orgId: ORG, entry: digestEntry(), feeds: [] });
    expect(notificationStore.appended.map((row) => row.input.recipientActorId)).toEqual([
      ALICE,
      BOB,
    ]);
  });

  test('publishing calls delivery even when no feeds match', async () => {
    const delivered: FeedDeliveryInput[] = [];
    const publisherWithDelivery = new PublishFeedEntryUseCase(store, notifier, {
      entryPublished: async (input) => {
        delivered.push(input);
      },
    });
    const result = await publisherWithDelivery.execute({
      orgId: ORG,
      actorId: null,
      actorKind: 'system',
      actorLabel: 'System',
      eventType: 'agent.post',
      title: 'No feeds match',
    });
    expect(result.deliveredFeedIds).toEqual([]);
    expect(delivered).toHaveLength(1);
    expect(delivered[0]?.feeds).toEqual([]);
  });
});

function digestEntry() {
  return {
    orgId: ORG,
    id: 'digest-entry',
    eventType: 'digest.daily',
    category: 'digests',
    title: 'Daily digest',
    body: 'Summary',
    blocks: [],
    severity: 'info' as const,
    facets: {
      eventType: 'digest.daily',
      category: 'digests',
      severity: 'info' as const,
      sourceId: null,
      boardId: null,
      workflowId: null,
      agentId: null,
      actorId: null,
      tags: [],
    },
    refs: {
      threadId: null,
      issueId: null,
      boardId: null,
      workflowId: null,
      workflowRunId: null,
      sourceId: null,
      approvalId: null,
    },
    actorId: null,
    actorKind: 'system' as const,
    actorLabel: 'Daily digest',
    targetFeedIds: [],
    dedupeKey: 'digest:daily:2026-01-01',
    occurredAt: CREATED_AT,
    createdAt: CREATED_AT,
    attachments: [],
  };
}
