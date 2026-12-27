import { Injectable, NotFoundException } from '@harnesys/brix';
import type { Feed } from '@harnesys/contracts';
import { FeedNotifierPort } from '../../domain/feeds/feed-notifier.port.ts';
import { FeedStorePort } from '../../domain/feeds/feed-store.port.ts';
import { toFeedDto } from './feed.mapper.ts';
import { assertFeedEditable, canEditFeed, requireFeed, summaryForFeed } from './feed-access.ts';
import { withFeedAudience } from './feed-notifications.ts';
import { isFeedSubscribed } from './feed-preferences.ts';

export interface SetFeedArchiveRequest {
  orgId: string;
  feedId: string;
  actorId: string;
  canWrite: boolean;
  canManageShared: boolean;
  archived: boolean;
}

@Injectable()
export class SetFeedArchiveUseCase {
  constructor(
    private readonly store: FeedStorePort,
    private readonly notifier: FeedNotifierPort,
  ) {}

  async execute(request: SetFeedArchiveRequest): Promise<Feed> {
    const existing = await requireFeed(this.store, request.orgId, request.feedId);
    const permissions = {
      canWrite: request.canWrite,
      canManageShared: request.canManageShared,
    };
    assertFeedEditable(existing, request.actorId, permissions);
    const now = new Date().toISOString();
    const updated = await this.store.updateFeed(request.orgId, request.feedId, {
      archivedAt: request.archived ? (existing.archivedAt ?? now) : null,
      updatedAt: now,
    });
    if (updated === undefined) {
      throw new NotFoundException(`feed not found: ${request.feedId}`);
    }
    const summary = await summaryForFeed(this.store, request.orgId, updated.id, request.actorId);
    const prefs = await this.store.findFeedPrefs(request.orgId, request.actorId);
    const editable = canEditFeed(updated, request.actorId, permissions);
    const feed = toFeedDto(updated, {
      canEdit: editable,
      canDelete: editable,
      subscribed: isFeedSubscribed(updated, prefs),
      unreadCount: summary.unreadCount,
      lastEntryAt: summary.lastEntryAt,
    });
    this.notifier.changed({
      orgId: request.orgId,
      reason: 'feed-updated',
      feed,
      rulesChanged: false,
      ...withFeedAudience(updated),
    });
    return feed;
  }
}
