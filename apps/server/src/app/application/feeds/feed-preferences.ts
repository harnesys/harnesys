import { ValidationException } from '@harnesys/brix';
import { FEED_PREFS_IDS_MAX } from '@harnesys/contracts';
import type { FeedRecord, FeedUserPrefsRecord } from '../../domain/feeds/feed.ts';

type FeedIdentity = Pick<FeedRecord, 'id' | 'visibility'>;

export interface FeedPreferenceLists {
  orderedFeedIds: string[];
  hiddenFeedIds: string[];
}

export function emptyFeedPreferences(): FeedPreferenceLists {
  return { orderedFeedIds: [], hiddenFeedIds: [] };
}

export function normalizeFeedPreferenceIds(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of ids) {
    const trimmed = raw.trim();
    if (trimmed.length === 0 || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

export function isFeedSubscribed(
  feed: Pick<FeedRecord, 'id' | 'visibility'>,
  prefs: Pick<FeedUserPrefsRecord, 'hiddenFeedIds'> | undefined,
): boolean {
  if (feed.visibility === 'personal') {
    return true;
  }
  return !(prefs?.hiddenFeedIds ?? []).includes(feed.id);
}

export function orderFeedsByPreferences<T extends Pick<FeedRecord, 'id'>>(
  feeds: readonly T[],
  orderedFeedIds: readonly string[] | undefined,
): T[] {
  if (orderedFeedIds === undefined || orderedFeedIds.length === 0) {
    return [...feeds];
  }
  const byId = new Map(feeds.map((feed) => [feed.id, feed]));
  const ordered: T[] = [];
  const placed = new Set<string>();
  for (const id of orderedFeedIds) {
    const feed = byId.get(id);
    if (feed === undefined || placed.has(id)) {
      continue;
    }
    placed.add(id);
    ordered.push(feed);
  }
  for (const feed of feeds) {
    if (!placed.has(feed.id)) {
      ordered.push(feed);
    }
  }
  return ordered;
}

export function validateFeedPreferenceIds(
  visibleFeeds: readonly FeedIdentity[],
  ids: readonly string[],
  kind: 'ordered' | 'hidden',
): void {
  if (ids.length > FEED_PREFS_IDS_MAX) {
    throw new ValidationException(`at most ${FEED_PREFS_IDS_MAX} feed ids are allowed`);
  }
  const byId = new Map(visibleFeeds.map((feed) => [feed.id, feed]));
  for (const id of ids) {
    const feed = byId.get(id);
    if (feed === undefined) {
      throw new ValidationException(`feed is not visible: ${id}`);
    }
    if (kind === 'hidden' && feed.visibility === 'personal') {
      throw new ValidationException(`personal feed cannot be hidden: ${id}`);
    }
  }
}
