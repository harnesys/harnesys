import { Injectable } from '@harnesys/brix';
import {
  FEED_ENTRIES_DEFAULT_LIMIT,
  FEED_ENTRIES_MAX_LIMIT,
  type ListFeedEntriesQuery,
  type ListFeedEntriesResponse,
} from '@harnesys/contracts';
import { FeedStorePort } from '../../domain/feeds/feed-store.port.ts';
import { toFeedEntryDto } from './feed.mapper.ts';
import { requireVisibleFeed } from './feed-access.ts';
import { decodeFeedCursor, encodeFeedCursor } from './feed-cursor.ts';

export interface ListFeedEntriesRequest {
  orgId: string;
  feedId: string;
  actorId: string;
  query: ListFeedEntriesQuery;
}

@Injectable()
export class ListFeedEntriesUseCase {
  constructor(private readonly store: FeedStorePort) {}

  async execute(request: ListFeedEntriesRequest): Promise<ListFeedEntriesResponse> {
    await requireVisibleFeed(this.store, request.orgId, request.feedId, request.actorId);
    const limit = Math.min(
      Math.max(request.query.limit ?? FEED_ENTRIES_DEFAULT_LIMIT, 1),
      FEED_ENTRIES_MAX_LIMIT,
    );
    const cursor =
      request.query.cursor === undefined ? undefined : decodeFeedCursor(request.query.cursor);
    const rows = await this.store.listFeedEntries(request.orgId, request.feedId, {
      limit: limit + 1,
      ...(cursor !== undefined ? { cursor } : {}),
    });
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const last = page.at(-1);
    const nextCursor =
      hasMore && last !== undefined
        ? encodeFeedCursor({ occurredAt: last.occurredAt, id: last.id })
        : null;
    return {
      items: page.map(toFeedEntryDto),
      nextCursor,
    };
  }
}
