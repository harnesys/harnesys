import { Injectable, NotFoundException } from '@harnesys/brix';
import type { MarkFeedReadResponse } from '@harnesys/contracts';
import { FeedNotifierPort } from '../../domain/feeds/feed-notifier.port.ts';
import { FeedStorePort } from '../../domain/feeds/feed-store.port.ts';
import { requireVisibleFeed, summaryForFeed } from './feed-access.ts';

export interface MarkFeedReadRequest {
  orgId: string;
  feedId: string;
  actorId: string;
  entryId?: string;
}

@Injectable()
export class MarkFeedReadUseCase {
  constructor(
    private readonly store: FeedStorePort,
    private readonly notifier: FeedNotifierPort,
  ) {}

  async execute(request: MarkFeedReadRequest): Promise<MarkFeedReadResponse> {
    await requireVisibleFeed(this.store, request.orgId, request.feedId, request.actorId);
    const now = new Date().toISOString();
    let readAt = now;
    if (request.entryId !== undefined) {
      const entry = await this.store.findEntry(request.orgId, request.entryId);
      if (entry === undefined) {
        throw new NotFoundException(`feed entry not found: ${request.entryId}`);
      }
      const entryFeedIds = await this.store.listEntryFeedIds(request.orgId, entry.id);
      if (!entryFeedIds.includes(request.feedId)) {
        throw new NotFoundException(`feed entry not found in feed: ${request.entryId}`);
      }
      readAt = entry.createdAt;
    }
    const existing = await this.store.findRead(request.orgId, request.feedId, request.actorId);
    const nextReadAt =
      existing !== undefined && existing.lastReadAt > readAt ? existing.lastReadAt : readAt;
    await this.store.markRead(request.orgId, request.feedId, request.actorId, nextReadAt, now);
    const summary = await summaryForFeed(
      this.store,
      request.orgId,
      request.feedId,
      request.actorId,
    );
    this.notifier.changed({
      orgId: request.orgId,
      reason: 'read-state-changed',
      feedId: request.feedId,
      entryId: request.entryId ?? null,
      unreadCount: summary.unreadCount,
      audienceActorIds: [request.actorId],
    });
    return { unreadCount: summary.unreadCount };
  }
}
