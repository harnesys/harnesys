import { Injectable } from '@harnesys/brix';
import type { Feed } from '@harnesys/contracts';
import { FeedStorePort } from '../../domain/feeds/feed-store.port.ts';
import { toFeedDto } from './feed.mapper.ts';
import { canEditFeed, requireVisibleFeed, summaryForFeed } from './feed-access.ts';
import { isFeedSubscribed } from './feed-preferences.ts';

export interface GetFeedRequest {
  orgId: string;
  feedId: string;
  actorId: string;
  canManageShared: boolean;
  canWrite?: boolean;
}

@Injectable()
export class GetFeedUseCase {
  constructor(private readonly store: FeedStorePort) {}

  async execute(request: GetFeedRequest): Promise<Feed> {
    const feed = await requireVisibleFeed(
      this.store,
      request.orgId,
      request.feedId,
      request.actorId,
    );
    const summary = await summaryForFeed(this.store, request.orgId, feed.id, request.actorId);
    const prefs = await this.store.findFeedPrefs(request.orgId, request.actorId);
    const editable = canEditFeed(feed, request.actorId, {
      canWrite: request.canWrite ?? true,
      canManageShared: request.canManageShared,
    });
    return toFeedDto(feed, {
      canEdit: editable,
      canDelete: editable,
      subscribed: isFeedSubscribed(feed, prefs),
      unreadCount: summary.unreadCount,
      lastEntryAt: summary.lastEntryAt,
    });
  }
}
