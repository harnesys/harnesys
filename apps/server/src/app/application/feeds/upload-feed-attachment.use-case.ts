import { randomUUID } from 'node:crypto';
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  ValidationException,
} from '@harnesys/brix';
import { FEED_ATTACHMENT_MAX_BYTES, type FeedAttachment } from '@harnesys/contracts';
import { FeedAttachmentStoragePort } from '../../domain/feeds/feed-attachment-storage.port.ts';
import { FeedNotifierPort } from '../../domain/feeds/feed-notifier.port.ts';
import { FeedStorePort } from '../../domain/feeds/feed-store.port.ts';
import { sanitizeFileName } from '../../domain/thread/attachment.ts';
import { toFeedAttachmentDto } from './feed.mapper.ts';
import { assertEntryModifiable, assertEntryVisible } from './feed-access.ts';
import { notifyEntryChange } from './feed-notifications.ts';

export interface UploadFeedAttachmentRequest {
  orgId: string;
  entryId: string;
  name: string;
  mediaType: string;
  bytes: Uint8Array;
  actorId: string;
  canWrite: boolean;
  canManageShared: boolean;
}

@Injectable()
export class UploadFeedAttachmentUseCase {
  constructor(
    private readonly store: FeedStorePort,
    private readonly storage: FeedAttachmentStoragePort,
    private readonly notifier: FeedNotifierPort,
  ) {}

  async execute(request: UploadFeedAttachmentRequest): Promise<FeedAttachment> {
    if (!request.canWrite) {
      throw new ForbiddenException('desk.write capability is required to upload attachments');
    }
    const entry = await this.store.findEntry(request.orgId, request.entryId);
    if (entry === undefined) {
      throw new NotFoundException(`feed entry not found: ${request.entryId}`);
    }
    if (entry.actorId !== request.actorId) {
      await assertEntryVisible(this.store, request.orgId, entry.id, request.actorId);
    }
    assertEntryModifiable(entry, request.actorId, request.canManageShared);
    if (request.bytes.byteLength === 0) {
      throw new ValidationException('attachment is empty');
    }
    if (request.bytes.byteLength > FEED_ATTACHMENT_MAX_BYTES) {
      throw new ValidationException('attachment exceeds the size limit');
    }
    const mediaType =
      request.mediaType.trim().length > 0 ? request.mediaType : 'application/octet-stream';
    const name = sanitizeFileName(request.name || 'file');
    const kind = mediaType.startsWith('image/') ? 'image' : 'file';
    const id = randomUUID();
    const path = await this.storage.write(request.orgId, entry.id, id, name, request.bytes);
    const record = await this.store.insertAttachment({
      orgId: request.orgId,
      id,
      entryId: entry.id,
      name,
      mediaType,
      sizeBytes: request.bytes.byteLength,
      kind,
      path,
      createdAt: new Date().toISOString(),
    });
    const updatedEntry = await this.store.findEntry(request.orgId, entry.id);
    if (updatedEntry !== undefined) {
      const feedIds = await this.store.listEntryFeedIds(request.orgId, entry.id);
      const feeds = (await this.store.listAllFeeds(request.orgId)).filter((feed) =>
        feedIds.includes(feed.id),
      );
      notifyEntryChange(this.notifier, request.orgId, 'entry-updated', updatedEntry, feeds);
    }
    return toFeedAttachmentDto(record);
  }
}
