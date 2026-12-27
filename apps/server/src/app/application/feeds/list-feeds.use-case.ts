import { Injectable } from '@harnesys/brix';
import type { Feed } from '@harnesys/contracts';
import { FeedStorePort } from '../../domain/feeds/feed-store.port.ts';
import { toFeedDto } from './feed.mapper.ts';
import { canEditFeed } from './feed-access.ts';
import { isFeedSubscribed, orderFeedsByPreferences } from './feed-preferences.ts';

export interface ListFeedsRequest {
  orgId: string;
  actorId: string;
  canManageShared: boolean;
  canWrite?: boolean;
  includeArchived?: boolean;
}

@Injectable()
export class ListFeedsUseCase {
  constructor(private readonly store: FeedStorePort) {}

  async execute(request: ListFeedsRequest): Promise<Feed[]> {
    const rows = await this.store.listFeeds(request.orgId, request.actorId, {
      includeArchived: request.includeArchived === true,
    });
    const prefs = await this.store.findFeedPrefs(request.orgId, request.actorId);
    const ordered = orderFeedsByPreferences(rows, prefs?.orderedFeedIds);
    const permissions = {
      canWrite: request.canWrite ?? true,
      canManageShared: request.canManageShared,
    };
    return ordered.map((row) => {
      const editable = canEditFeed(row, request.actorId, permissions);
      return toFeedDto(row, {
        canEdit: editable,
        canDelete: editable,
        subscribed: isFeedSubscribed(row, prefs),
        unreadCount: row.unreadCount,
        lastEntryAt: row.lastEntryAt,
      });
    });
  }
}
