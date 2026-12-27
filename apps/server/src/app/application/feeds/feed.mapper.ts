import {
  type Feed,
  type FeedAttachment,
  FeedAttachmentSchema,
  type FeedEntry,
  FeedEntrySchema,
  FeedSchema,
} from '@harnesys/contracts';
import type { FeedAttachmentRecord, FeedEntryRecord, FeedRecord } from '../../domain/feeds/feed.ts';

export interface FeedDtoOptions {
  canEdit: boolean;
  canDelete: boolean;
  subscribed: boolean;
  unreadCount: number;
  lastEntryAt: string | null;
}

export function toFeedDto(record: FeedRecord, options: FeedDtoOptions): Feed {
  return FeedSchema.parse({
    id: record.id,
    name: record.name,
    description: record.description,
    icon: record.icon,
    color: record.color,
    visibility: record.visibility,
    ownerActorId: record.ownerActorId,
    rules: record.rules,
    canEdit: options.canEdit,
    canDelete: options.canDelete,
    subscribed: options.subscribed,
    unreadCount: options.unreadCount,
    lastEntryAt: options.lastEntryAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    archivedAt: record.archivedAt,
  });
}

export function toFeedAttachmentDto(record: FeedAttachmentRecord): FeedAttachment {
  return FeedAttachmentSchema.parse({
    id: record.id,
    name: record.name,
    mediaType: record.mediaType,
    sizeBytes: record.sizeBytes,
    kind: record.kind,
    createdAt: record.createdAt,
  });
}

export function toFeedEntryDto(record: FeedEntryRecord): FeedEntry {
  return FeedEntrySchema.parse({
    id: record.id,
    eventType: record.eventType,
    category: record.category,
    title: record.title,
    body: record.body,
    blocks: record.blocks,
    severity: record.severity,
    facets: record.facets,
    refs: record.refs,
    actorId: record.actorId,
    actorKind: record.actorKind,
    actorLabel: record.actorLabel,
    occurredAt: record.occurredAt,
    createdAt: record.createdAt,
    attachments: record.attachments.map(toFeedAttachmentDto),
  });
}
