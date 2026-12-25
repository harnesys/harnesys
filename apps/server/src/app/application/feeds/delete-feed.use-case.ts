import { Injectable, NotFoundException } from '@harnesys/brix';
import { FeedNotifierPort } from '../../domain/feeds/feed-notifier.port.ts';
import { FeedStorePort } from '../../domain/feeds/feed-store.port.ts';
import { assertFeedEditable, requireFeed } from './feed-access.ts';
import { withFeedAudience } from './feed-notifications.ts';

export interface DeleteFeedRequest {
  orgId: string;
  feedId: string;
  actorId: string;
  canManageShared: boolean;
  canWrite?: boolean;
}

@Injectable()
export class DeleteFeedUseCase {
  constructor(
    private readonly store: FeedStorePort,
    private readonly notifier: FeedNotifierPort,
  ) {}

  async execute(request: DeleteFeedRequest): Promise<void> {
    const feed = await requireFeed(this.store, request.orgId, request.feedId);
    assertFeedEditable(feed, request.actorId, {
      canWrite: request.canWrite ?? true,
      canManageShared: request.canManageShared,
    });
    const removed = await this.store.deleteFeed(request.orgId, request.feedId);
    if (!removed) {
      throw new NotFoundException(`feed not found: ${request.feedId}`);
    }
    this.notifier.changed({
      orgId: request.orgId,
      reason: 'feed-deleted',
      feedId: request.feedId,
      ...withFeedAudience(feed),
    });
  }
}
