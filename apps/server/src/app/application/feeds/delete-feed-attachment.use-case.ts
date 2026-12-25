import { ForbiddenException, Injectable, NotFoundException } from '@harnesys/brix';
import { FeedAttachmentStoragePort } from '../../domain/feeds/feed-attachment-storage.port.ts';
import { FeedStorePort } from '../../domain/feeds/feed-store.port.ts';
import { assertEntryModifiable, assertEntryVisible } from './feed-access.ts';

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
    await assertEntryVisible(this.store, request.orgId, request.entryId, request.actorId);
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
  }
}
