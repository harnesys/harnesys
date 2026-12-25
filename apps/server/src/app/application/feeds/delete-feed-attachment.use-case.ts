import { ForbiddenException, Injectable, NotFoundException } from '@harnesys/brix';
import { FeedAttachmentStoragePort } from '../../domain/feeds/feed-attachment-storage.port.ts';
import { FeedNotifierPort } from '../../domain/feeds/feed-notifier.port.ts';
import { FeedStorePort } from '../../domain/feeds/feed-store.port.ts';
import { assertEntryModifiable, assertEntryVisible } from './feed-access.ts';
import { notifyEntryChange } from './feed-notifications.ts';

export interface DeleteFeedAttachmentRequest {
  orgId: string;
  entryId: string;
  attachmentId: string;
  actorId: string;
  canWrite: boolean;
  canManageShared: boolean;
}

@Injectable()
export class DeleteFeedAttachmentUseCase {
  constructor(
    private readonly store: FeedStorePort,
    private readonly storage: FeedAttachmentStoragePort,
    private readonly notifier: FeedNotifierPort,
  ) {}

  async execute(request: DeleteFeedAttachmentRequest): Promise<void> {
    if (!request.canWrite) {
      throw new ForbiddenException('desk.write capability is required to remove attachments');
    }
    const entry = await this.store.findEntry(request.orgId, request.entryId);
    if (entry === undefined) {
      throw new NotFoundException(`feed entry not found: ${request.entryId}`);
    }
    const attachment = await this.store.findAttachment(
      request.orgId,
      request.entryId,
      request.attachmentId,
    );
    if (attachment === undefined) {
      throw new NotFoundException(`feed attachment not found: ${request.attachmentId}`);
    }
    if (entry.actorId !== request.actorId) {
      await assertEntryVisible(this.store, request.orgId, request.entryId, request.actorId);
    }
    assertEntryModifiable(entry, request.actorId, request.canManageShared);
    const removed = await this.store.deleteAttachment(
      request.orgId,
      request.entryId,
      request.attachmentId,
    );
    if (!removed) {
      throw new NotFoundException(`feed attachment not found: ${request.attachmentId}`);
    }
    await this.storage.removeOne(request.orgId, request.entryId, request.attachmentId);
    const updatedEntry = await this.store.findEntry(request.orgId, request.entryId);
    if (updatedEntry !== undefined) {
      const feedIds = await this.store.listEntryFeedIds(request.orgId, request.entryId);
      const feeds = (await this.store.listAllFeeds(request.orgId)).filter((feed) =>
        feedIds.includes(feed.id),
      );
      notifyEntryChange(this.notifier, request.orgId, 'entry-updated', updatedEntry, feeds);
    }
  }
}
