import { beforeEach, describe, expect, test } from 'bun:test';
import { ForbiddenException, ValidationException } from '@harnesys/brix';
import { CreateFeedUseCase } from './create-feed.use-case.ts';
import { ALICE, BOB, MemoryFeedStore, ORG, RecordingNotifier } from './feeds.use-case.fakes.ts';
import { feedBody, ruleWith } from './feeds.use-case.fixtures.ts';
import { GetFeedUseCase } from './get-feed.use-case.ts';
import { ListFeedsUseCase } from './list-feeds.use-case.ts';
import { UpdateFeedPreferencesUseCase } from './update-feed-preferences.use-case.ts';

let store: MemoryFeedStore;
let createFeed: CreateFeedUseCase;
let listFeeds: ListFeedsUseCase;
let updatePreferences: UpdateFeedPreferencesUseCase;
let getFeed: GetFeedUseCase;

beforeEach(() => {
  store = new MemoryFeedStore();
  createFeed = new CreateFeedUseCase(store, new RecordingNotifier());
  listFeeds = new ListFeedsUseCase(store);
  updatePreferences = new UpdateFeedPreferencesUseCase(store, listFeeds);
  getFeed = new GetFeedUseCase(store);
});

async function createFeedFor(
  actorId: string,
  visibility: 'org' | 'personal',
  name: string,
  createdAt: string,
) {
  const feed = await createFeed.execute({
    orgId: ORG,
    actorId,
    canWrite: true,
    canManageShared: true,
    body: feedBody(visibility, ruleWith({ eventTypes: ['issue.created'] }), name),
  });
  const record = store.feeds.get(`${ORG}:${feed.id}`);
  if (record !== undefined) {
    record.createdAt = createdAt;
    record.updatedAt = createdAt;
  }
  return feed;
}

describe('feed preferences and subscriptions', () => {
  test('list feeds returns all visible feeds subscribed by default in default order', async () => {
    const shared = await createFeedFor(ALICE, 'org', 'Shared', '2026-01-01T00:00:02.000Z');
    const personal = await createFeedFor(ALICE, 'personal', 'Personal', '2026-01-01T00:00:01.000Z');
    const aliceFeeds = await listFeeds.execute({
      orgId: ORG,
      actorId: ALICE,
      canManageShared: true,
    });
    expect(aliceFeeds.map((feed) => feed.id)).toEqual([personal.id, shared.id]);
    expect(aliceFeeds.every((feed) => feed.subscribed)).toBe(true);

    const bobFeeds = await listFeeds.execute({
      orgId: ORG,
      actorId: BOB,
      canManageShared: false,
    });
    expect(bobFeeds.map((feed) => feed.id)).toEqual([shared.id]);
    expect(bobFeeds[0]?.subscribed).toBe(true);
  });

  test('hiding shared feeds and ordering are per user and applied to list and get', async () => {
    const first = await createFeedFor(ALICE, 'org', 'First', '2026-01-01T00:00:01.000Z');
    const second = await createFeedFor(ALICE, 'org', 'Second', '2026-01-01T00:00:02.000Z');
    const personal = await createFeedFor(ALICE, 'personal', 'Personal', '2026-01-01T00:00:03.000Z');

    const updated = await updatePreferences.execute({
      orgId: ORG,
      actorId: ALICE,
      canWrite: true,
      canManageShared: true,
      body: {
        orderedFeedIds: [second.id, personal.id],
        hiddenFeedIds: [first.id],
      },
    });
    expect(updated.map((feed) => feed.id)).toEqual([second.id, personal.id, first.id]);
    expect(updated.find((feed) => feed.id === first.id)?.subscribed).toBe(false);
    expect(updated.find((feed) => feed.id === second.id)?.subscribed).toBe(true);
    expect(updated.find((feed) => feed.id === personal.id)?.subscribed).toBe(true);

    const listed = await listFeeds.execute({
      orgId: ORG,
      actorId: ALICE,
      canManageShared: true,
    });
    expect(listed.map((feed) => feed.id)).toEqual([second.id, personal.id, first.id]);
    expect(listed.find((feed) => feed.id === first.id)?.subscribed).toBe(false);

    const detail = await getFeed.execute({
      orgId: ORG,
      feedId: first.id,
      actorId: ALICE,
      canManageShared: true,
    });
    expect(detail.subscribed).toBe(false);

    const bobList = await listFeeds.execute({
      orgId: ORG,
      actorId: BOB,
      canManageShared: false,
    });
    expect(bobList.map((feed) => feed.id)).toEqual([first.id, second.id]);
    expect(bobList.every((feed) => feed.subscribed)).toBe(true);
  });

  test('partial preferences keep the omitted list', async () => {
    const first = await createFeedFor(ALICE, 'org', 'First', '2026-01-01T00:00:01.000Z');
    const second = await createFeedFor(ALICE, 'org', 'Second', '2026-01-01T00:00:02.000Z');
    await updatePreferences.execute({
      orgId: ORG,
      actorId: ALICE,
      canWrite: true,
      canManageShared: true,
      body: { orderedFeedIds: [second.id, first.id], hiddenFeedIds: [first.id] },
    });
    const updated = await updatePreferences.execute({
      orgId: ORG,
      actorId: ALICE,
      canWrite: true,
      canManageShared: true,
      body: { hiddenFeedIds: [] },
    });
    expect(updated.map((feed) => feed.id)).toEqual([second.id, first.id]);
    expect(updated.every((feed) => feed.subscribed)).toBe(true);
  });

  test('rejects unknown, non-visible and personal hidden ids and requires desk.write', async () => {
    const shared = await createFeedFor(ALICE, 'org', 'Shared', '2026-01-01T00:00:01.000Z');
    const alicePersonal = await createFeedFor(
      ALICE,
      'personal',
      'Alice personal',
      '2026-01-01T00:00:02.000Z',
    );
    const base = {
      orgId: ORG,
      actorId: BOB,
      canWrite: true,
      canManageShared: false,
    };
    await expect(
      updatePreferences.execute({ ...base, body: { orderedFeedIds: ['missing'] } }),
    ).rejects.toBeInstanceOf(ValidationException);
    await expect(
      updatePreferences.execute({ ...base, body: { orderedFeedIds: [alicePersonal.id] } }),
    ).rejects.toBeInstanceOf(ValidationException);
    await expect(
      updatePreferences.execute({
        ...base,
        actorId: ALICE,
        canManageShared: true,
        body: { hiddenFeedIds: [alicePersonal.id] },
      }),
    ).rejects.toBeInstanceOf(ValidationException);
    await expect(
      updatePreferences.execute({ ...base, body: { hiddenFeedIds: ['missing'] } }),
    ).rejects.toBeInstanceOf(ValidationException);
    await expect(
      updatePreferences.execute({
        ...base,
        canWrite: false,
        body: { orderedFeedIds: [shared.id] },
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      updatePreferences.execute({
        ...base,
        body: { orderedFeedIds: [alicePersonal.id] },
      }),
    ).rejects.toBeInstanceOf(ValidationException);
  });
});
