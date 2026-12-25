import { beforeEach, describe, expect, test } from 'bun:test';
import { CreateFeedUseCase } from './create-feed.use-case.ts';
import { ALICE, BOB, MemoryFeedStore, ORG, RecordingNotifier } from './feeds.use-case.fakes.ts';
import { facetsOf, feedBody, ruleWith } from './feeds.use-case.fixtures.ts';
import { PublishFeedEntryUseCase } from './publish-feed-entry.use-case.ts';
import { UpdateFeedUseCase } from './update-feed.use-case.ts';

let store: MemoryFeedStore;
let notifier: RecordingNotifier;
let createFeed: CreateFeedUseCase;
let updateFeed: UpdateFeedUseCase;
let publisher: PublishFeedEntryUseCase;

beforeEach(() => {
  store = new MemoryFeedStore();
  notifier = new RecordingNotifier();
  createFeed = new CreateFeedUseCase(store, notifier);
  updateFeed = new UpdateFeedUseCase(store, notifier);
  publisher = new PublishFeedEntryUseCase(store, notifier);
});

describe('feed use cases', () => {
  test('creating a feed backfills feed items from recent entries matching the rule', async () => {
    store.seedEntry({
      facets: facetsOf('issue.created', 'issues', 'info', { tags: ['bug'] }),
    });
    store.seedEntry({
      facets: facetsOf('issue.commented', 'issues', 'info', { tags: ['question'] }),
    });
    store.seedEntry({ facets: facetsOf('workflow.run_settled', 'workflows', 'success') });
    const feed = await createFeed.execute({
      orgId: ORG,
      actorId: ALICE,
      canWrite: true,
      canManageShared: true,
      body: feedBody('org', ruleWith({ categories: ['issues'] })),
    });
    expect(feed.visibility).toBe('org');
    expect(feed.canEdit).toBe(true);
    expect(feed.unreadCount).toBe(2);
    expect(feed.lastEntryAt).toBe('2026-01-01T00:00:02.000Z');
    const entries = await store.listFeedEntries(ORG, feed.id, { limit: 10 });
    expect(entries.map((entry) => entry.eventType)).toEqual(['issue.commented', 'issue.created']);
    expect(notifier.events).toEqual([
      { orgId: ORG, reason: 'feed-created', feedId: feed.id, entryId: null },
    ]);
  });

  test('publish matches feed rules unless explicit target feed ids are supplied', async () => {
    const issuesFeed = await createFeed.execute({
      orgId: ORG,
      actorId: ALICE,
      canWrite: true,
      canManageShared: true,
      body: feedBody('org', ruleWith({ eventTypes: ['issue.created'] }), 'Issues'),
    });
    const personalFeed = await createFeed.execute({
      orgId: ORG,
      actorId: BOB,
      canWrite: true,
      canManageShared: false,
      body: feedBody('personal', ruleWith({ eventTypes: ['issue.created'] }), 'Mine'),
    });
    const matched = await publisher.execute({
      orgId: ORG,
      actorId: null,
      actorKind: 'system',
      actorLabel: 'System',
      eventType: 'issue.created',
      title: 'Issue created',
    });
    expect(matched.created).toBe(true);
    expect(new Set(matched.deliveredFeedIds)).toEqual(new Set([issuesFeed.id, personalFeed.id]));
    const entryScoped = await publisher.execute({
      orgId: ORG,
      actorId: ALICE,
      actorKind: 'user',
      actorLabel: 'Alice',
      eventType: 'issue.created',
      title: 'Targeted',
      targetFeedIds: [issuesFeed.id],
    });
    expect(entryScoped.deliveredFeedIds).toEqual([issuesFeed.id]);
    const entriesInPersonal = await store.listFeedEntries(ORG, personalFeed.id, { limit: 10 });
    expect(entriesInPersonal).toHaveLength(1);
  });

  test('dedupe key returns the existing entry without duplicating feed items', async () => {
    const feed = await createFeed.execute({
      orgId: ORG,
      actorId: ALICE,
      canWrite: true,
      canManageShared: true,
      body: feedBody('org', ruleWith({ eventTypes: ['issue.created'] })),
    });
    notifier.events.length = 0;
    const first = await publisher.execute({
      orgId: ORG,
      actorId: null,
      actorKind: 'system',
      actorLabel: 'System',
      eventType: 'issue.created',
      title: 'Issue created',
      dedupeKey: 'issue:1:created',
    });
    const second = await publisher.execute({
      orgId: ORG,
      actorId: null,
      actorKind: 'system',
      actorLabel: 'System',
      eventType: 'issue.created',
      title: 'Issue created',
      dedupeKey: 'issue:1:created',
    });
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.entryId).toBe(first.entryId);
    expect(second.deliveredFeedIds).toEqual([]);
    expect(await store.listEntryFeedIds(ORG, first.entryId)).toEqual([feed.id]);
    expect(notifier.events).toHaveLength(1);
  });

  test('targeted posts stay inside their target feeds when other feeds are created or edited', async () => {
    const personalFeed = await createFeed.execute({
      orgId: ORG,
      actorId: BOB,
      canWrite: true,
      canManageShared: false,
      body: feedBody('personal', ruleWith({ eventTypes: ['user.post'] }), 'Bob notes'),
    });
    const posted = await publisher.execute({
      orgId: ORG,
      actorId: BOB,
      actorKind: 'user',
      actorLabel: 'Bob',
      eventType: 'user.post',
      title: 'Private note',
      targetFeedIds: [personalFeed.id],
    });
    expect(posted.deliveredFeedIds).toEqual([personalFeed.id]);
    const orgFeed = await createFeed.execute({
      orgId: ORG,
      actorId: ALICE,
      canWrite: true,
      canManageShared: true,
      body: feedBody('org', ruleWith({ eventTypes: ['user.post'] }), 'Org notes'),
    });
    expect(await store.listFeedEntries(ORG, orgFeed.id, { limit: 10 })).toHaveLength(0);
    expect(await store.listFeedEntries(ORG, personalFeed.id, { limit: 10 })).toHaveLength(1);
  });

  test('updating feed rules rebuilds feed items', async () => {
    store.seedEntry({ facets: facetsOf('issue.created', 'issues', 'info') });
    store.seedEntry({ facets: facetsOf('workflow.run_settled', 'workflows', 'success') });
    const feed = await createFeed.execute({
      orgId: ORG,
      actorId: ALICE,
      canWrite: true,
      canManageShared: true,
      body: feedBody('org', ruleWith({ categories: ['issues'] })),
    });
    notifier.events.length = 0;
    const updated = await updateFeed.execute({
      orgId: ORG,
      feedId: feed.id,
      actorId: ALICE,
      canWrite: true,
      canManageShared: true,
      body: { rules: ruleWith({ eventTypes: ['workflow.run_settled'] }) },
    });
    expect(updated.rules.include.eventTypes).toEqual(['workflow.run_settled']);
    const entries = await store.listFeedEntries(ORG, feed.id, { limit: 10 });
    expect(entries.map((entry) => entry.eventType)).toEqual(['workflow.run_settled']);
    expect(notifier.events).toEqual([
      { orgId: ORG, reason: 'feed-updated', feedId: feed.id, entryId: null },
    ]);
  });
});
