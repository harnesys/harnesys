import type { FeedEntryRecord, FeedRecord } from '../../domain/feeds/feed.ts';
import type { FeedNotifierPort } from '../../domain/feeds/feed-notifier.port.ts';
import { toFeedEntryDto } from './feed.mapper.ts';

/**
 * Personal feeds are private to their owner actor; org feeds broadcast to the
 * whole org. Empty arrays mean the frame is delivered to no one.
 */
export function feedAudienceActorIds(
  feed: Pick<FeedRecord, 'visibility' | 'ownerActorId'>,
): readonly string[] | undefined {
  if (feed.visibility !== 'personal') {
    return undefined;
  }
  return feed.ownerActorId === null ? [] : [feed.ownerActorId];
}

export function withFeedAudience(
  feed: Pick<FeedRecord, 'visibility' | 'ownerActorId'>,
): { audienceActorIds: readonly string[] } | Record<string, never> {
  const audienceActorIds = feedAudienceActorIds(feed);
  return audienceActorIds === undefined ? {} : { audienceActorIds };
}

export function notifyEntryChange(
  notifier: FeedNotifierPort,
  orgId: string,
  reason: 'entry-created' | 'entry-updated',
  entry: FeedEntryRecord,
  feeds: readonly Pick<FeedRecord, 'id' | 'visibility' | 'ownerActorId'>[],
): void {
  if (feeds.length === 0) {
    return;
  }
  const dto = toFeedEntryDto(entry);
  for (const feed of feeds) {
    notifier.changed({
      orgId,
      reason,
      feedId: feed.id,
      entry: dto,
      ...withFeedAudience(feed),
    });
  }
}
