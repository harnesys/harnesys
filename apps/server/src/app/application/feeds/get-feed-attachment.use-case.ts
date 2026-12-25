import { Injectable, NotFoundException } from '@harnesys/brix';
import type { FeedAttachmentRecord } from '../../domain/feeds/feed.ts';
import { FeedAttachmentStoragePort } from '../../domain/feeds/feed-attachment-storage.port.ts';
import { FeedStorePort } from '../../domain/feeds/feed-store.port.ts';
import { assertEntryVisible } from './feed-access.ts';

export interface GetFeedAttachmentRequest {
  orgId: string;
  entryId: string;
  attachmentId: string;
  actorId: string;
}

export interface FeedAttachmentContent {
  meta: FeedAttachmentRecord;
  bytes: Uint8Array;
  name: string;
  mediaType: string;
}

@Injectable()
export class GetFeedAttachmentUseCase {
  constructor(
    private readonly store: FeedStorePort,
    private readonly storage: FeedAttachmentStoragePort,
  ) {}

  async execute(request: GetFeedAttachmentRequest): Promise<FeedAttachmentContent> {
    const attachment = await this.store.findAttachment(
      request.orgId,
      request.entryId,
      request.attachmentId,
    );
    if (attachment === undefined) {
      throw new NotFoundException(`feed attachment not found: ${request.attachmentId}`);
    }
    await assertEntryVisible(this.store, request.orgId, request.entryId, request.actorId);
    const bytes = await this.storage.read(request.orgId, attachment.path);
    if (bytes === undefined) {
      throw new NotFoundException(`feed attachment content not found: ${request.attachmentId}`);
    }
    return {
      meta: attachment,
      bytes,
      name: attachment.name,
      mediaType: attachment.mediaType,
    };
  }
}
