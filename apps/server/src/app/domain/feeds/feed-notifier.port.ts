import type { Feed, FeedEntry } from '@harnesys/contracts';

interface FeedChangedBase {
  orgId: string;
  /**
   * When set, only the listed user actor ids receive the SSE frame. Omitted
   * means org-wide. Personal feed changes always target their owner actor so
   * entry content never leaves the owner's feed.
   */
  audienceActorIds?: readonly string[];
}

export type FeedChangedEvent =
  | (FeedChangedBase & { reason: 'feed-created'; feed: Feed })
  | (FeedChangedBase & { reason: 'feed-updated'; feed: Feed; rulesChanged: boolean })
  | (FeedChangedBase & { reason: 'feed-deleted'; feedId: string })
  | (FeedChangedBase & { reason: 'entry-created'; feedId: string; entry: FeedEntry })
  | (FeedChangedBase & { reason: 'entry-updated'; feedId: string; entry: FeedEntry })
  | (FeedChangedBase & {
      reason: 'read-state-changed';
      feedId: string;
      entryId: string | null;
      unreadCount: number;
    });

export abstract class FeedNotifierPort {
  abstract changed(event: FeedChangedEvent): void;
}
