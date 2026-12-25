import { beforeEach, describe, expect, test } from 'bun:test';
import { ForbiddenException } from '@harnesys/brix';
import { emptyFeedRule } from '../../domain/feeds/feed-rules.ts';
import { CreateFeedUseCase } from './create-feed.use-case.ts';
import { ALICE, BOB, MemoryFeedStore, ORG, RecordingNotifier } from './feeds.use-case.fakes.ts';
import { feedBody, ruleWith } from './feeds.use-case.fixtures.ts';
import { GetFeedUseCase } from './get-feed.use-case.ts';
import { ListFeedsUseCase } from './list-feeds.use-case.ts';
import { UpdateFeedUseCase } from './update-feed.use-case.ts';

let store: MemoryFeedStore;
let notifier: RecordingNotifier;
let createFeed: CreateFeedUseCase;
let updateFeed: UpdateFeedUseCase;
let listFeeds: ListFeedsUseCase;
let getFeed: GetFeedUseCase;

beforeEach(() => {
  store = new MemoryFeedStore();
  notifier = new RecordingNotifier();
  createFeed = new CreateFeedUseCase(store, notifier);
  updateFeed = new UpdateFeedUseCase(store, notifier);
  listFeeds = new ListFeedsUseCase(store);
  getFeed = new GetFeedUseCase(store);
});

describe('feed access control', () => {
  test('personal feeds are visible and editable only by the owner actor', async () => {
    const personal = await createFeed.execute({
      orgId: ORG,
      actorId: ALICE,
      canWrite: true,
      canManageShared: false,
      body: feedBody('personal', ruleWith({ eventTypes: ['user.post'] }), 'Personal'),
    });
    expect(
      (await listFeeds.execute({ orgId: ORG, actorId: BOB, canManageShared: false })).map(
        (feed) => feed.id,
      ),
    ).not.toContain(personal.id);
    expect(
      (await listFeeds.execute({ orgId: ORG, actorId: ALICE, canManageShared: false })).map(
        (feed) => feed.id,
      ),
    ).toContain(personal.id);
    await expect(
      getFeed.execute({ orgId: ORG, feedId: personal.id, actorId: BOB, canManageShared: false }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      updateFeed.execute({
        orgId: ORG,
        feedId: personal.id,
        actorId: BOB,
        canWrite: true,
        canManageShared: true,
        body: { name: 'Hijack' },
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  test('shared feeds require org.update and personal feeds require desk.write', async () => {
    await expect(
      createFeed.execute({
        orgId: ORG,
        actorId: ALICE,
        canWrite: true,
        canManageShared: false,
        body: feedBody('org', emptyFeedRule()),
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      createFeed.execute({
        orgId: ORG,
        actorId: ALICE,
        canWrite: false,
        canManageShared: true,
        body: feedBody('personal', emptyFeedRule()),
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
