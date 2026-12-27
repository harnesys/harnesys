import { ForbiddenException, NotFoundException } from '@harnesys/brix';
import type { FeedEntryRecord, FeedRecord, FeedSummaryRecord } from '../../domain/feeds/feed.ts';
import type { FeedStorePort } from '../../domain/feeds/feed-store.port.ts';
import { ActorDirectory } from '../actors/actor-directory.ts';

export interface FeedUserActor {
  actorId: string;
  displayName: string;
}

export interface FeedPermissions {
  canWrite: boolean;
  canManageShared: boolean;
}

export async function resolveFeedUserActor(
  actors: ActorDirectory,
  orgId: string,
  userId: string,
): Promise<FeedUserActor> {
  const actor = await actors.ensureUserActor(orgId, userId);
  if (actor === null) {
    throw new NotFoundException('user actor not found for this org');
  }
  return { actorId: actor.id, displayName: actor.displayName };
}

export function canViewFeed(feed: FeedRecord, actorId: string): boolean {
  return feed.visibility === 'org' || feed.ownerActorId === actorId;
}

export function canEditFeed(
  feed: FeedRecord,
  actorId: string,
  permissions: Pick<FeedPermissions, 'canWrite' | 'canManageShared'>,
): boolean {
  if (feed.visibility === 'org') {
    return permissions.canManageShared;
  }
  return permissions.canWrite && feed.ownerActorId === actorId;
}

export function assertFeedVisible(feed: FeedRecord, actorId: string): void {
  if (!canViewFeed(feed, actorId)) {
    throw new ForbiddenException('feed is not visible to this actor');
  }
}

export function assertFeedEditable(
  feed: FeedRecord,
  actorId: string,
  permissions: FeedPermissions,
): void {
  if (feed.visibility === 'org') {
    if (!permissions.canManageShared) {
      throw new ForbiddenException('org.update capability is required to manage shared feeds');
    }
    return;
  }
  if (!permissions.canWrite) {
    throw new ForbiddenException('desk.write capability is required to modify personal feeds');
  }
  if (feed.ownerActorId !== actorId) {
    throw new ForbiddenException('only the owner can modify this personal feed');
  }
}

export async function requireFeed(
  store: FeedStorePort,
  orgId: string,
  feedId: string,
): Promise<FeedRecord> {
  const feed = await store.findFeed(orgId, feedId);
  if (feed === undefined) {
    throw new NotFoundException(`feed not found: ${feedId}`);
  }
  return feed;
}

export async function requireVisibleFeed(
  store: FeedStorePort,
  orgId: string,
  feedId: string,
  actorId: string,
): Promise<FeedRecord> {
  const feed = await requireFeed(store, orgId, feedId);
  assertFeedVisible(feed, actorId);
  return feed;
}

export async function requireEditableFeed(
  store: FeedStorePort,
  orgId: string,
  feedId: string,
  actorId: string,
  permissions: FeedPermissions,
): Promise<FeedRecord> {
  const feed = await requireFeed(store, orgId, feedId);
  assertFeedEditable(feed, actorId, permissions);
  return feed;
}

export async function summaryForFeed(
  store: FeedStorePort,
  orgId: string,
  feedId: string,
  actorId: string,
): Promise<Pick<FeedSummaryRecord, 'unreadCount' | 'lastEntryAt'>> {
  const feeds = await store.listFeeds(orgId, actorId, { includeArchived: true });
  const summary = feeds.find((feed) => feed.id === feedId);
  return {
    unreadCount: summary?.unreadCount ?? 0,
    lastEntryAt: summary?.lastEntryAt ?? null,
  };
}

export async function assertEntryVisible(
  store: FeedStorePort,
  orgId: string,
  entryId: string,
  actorId: string,
): Promise<void> {
  const feeds = await store.listFeeds(orgId, actorId, { includeArchived: true });
  const visibleFeedIds = new Set(feeds.map((feed) => feed.id));
  if (visibleFeedIds.size === 0) {
    throw new ForbiddenException('entry is not visible to this actor');
  }
  const entryFeedIds = await store.listEntryFeedIds(orgId, entryId);
  if (!entryFeedIds.some((feedId) => visibleFeedIds.has(feedId))) {
    throw new ForbiddenException('entry is not visible to this actor');
  }
}

/** Attachments may be changed by the entry author or an org feed manager. */
export function assertEntryModifiable(
  entry: FeedEntryRecord,
  actorId: string,
  canManageShared: boolean,
): void {
  if (!canManageShared && entry.actorId !== actorId) {
    throw new ForbiddenException('only the author or an org admin can change this attachment');
  }
}
