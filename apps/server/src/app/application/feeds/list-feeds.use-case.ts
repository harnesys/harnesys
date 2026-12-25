import { Injectable } from '@harnesys/brix';
import type { Feed } from '@harnesys/contracts';
import { FeedStorePort } from '../../domain/feeds/feed-store.port.ts';
import { toFeedDto } from './feed.mapper.ts';
import { canEditFeed } from './feed-access.ts';

export interface ListFeedsRequest {
  orgId: string;
  actorId: string;
  canManageShared: boolean;
  canWrite?: boolean;
}

@Injectable()
export class ListFeedsUseCase {
  constructor(private readonly store: FeedStorePort) {}

  async execute(request: ListFeedsRequest): Promise<Feed[]> {
    const rows = await this.store.listFeeds(request.orgId, request.actorId);
    const permissions = {
      canWrite: request.canWrite ?? true,
      canManageShared: request.canManageShared,
    };
    return rows.map((row) => {
      const editable = canEditFeed(row, request.actorId, permissions);
      return toFeedDto(row, {
        canEdit: editable,
        canDelete: editable,
        unreadCount: row.unreadCount,
        lastEntryAt: row.lastEntryAt,
      });
    });
  }
}
