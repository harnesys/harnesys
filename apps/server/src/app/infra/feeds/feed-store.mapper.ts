import {
  FeedActorKindSchema,
  FeedAttachmentKindSchema,
  FeedBlockSchema,
  FeedEntryFacetsSchema,
  FeedEntryRefsSchema,
  type FeedRule,
  FeedRuleSchema,
  FeedSeveritySchema,
  FeedVisibilitySchema,
} from '@harnesys/contracts';
import type { Selectable } from 'kysely';
import { z } from 'zod';
import type {
  FeedAttachmentRecord,
  FeedEntryRecord,
  FeedRecord,
  FeedUserPrefsRecord,
} from '../../domain/feeds/feed.ts';
import type {
  FeedAttachmentsTable,
  FeedEntriesTable,
  FeedsTable,
  FeedUserPrefsTable,
} from '../persistence/schema/org-db.feeds.ts';

const BlocksSchema = z.array(FeedBlockSchema);
const TargetFeedIdsSchema = z.array(z.string().min(1));

export function serializeRule(rule: FeedRule): string {
  return JSON.stringify(FeedRuleSchema.parse(rule));
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function parseIdList(raw: string): string[] {
  const parsed = parseJson(raw);
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed.filter((value): value is string => typeof value === 'string' && value.length > 0);
}

export function toFeedRecord(row: Selectable<FeedsTable>): FeedRecord {
  return {
    orgId: row.org_id,
    id: row.id,
    name: row.name,
    description: row.description,
    icon: row.icon,
    color: row.color,
    visibility: FeedVisibilitySchema.parse(row.visibility),
    ownerActorId: row.owner_actor_id,
    rules: FeedRuleSchema.parse(parseJson(row.rules_json)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at,
  };
}

export function toEntryRecord(
  row: Selectable<FeedEntriesTable>,
  attachments: FeedAttachmentRecord[],
): FeedEntryRecord {
  return {
    orgId: row.org_id,
    id: row.id,
    eventType: row.event_type,
    category: row.category,
    title: row.title,
    body: row.body,
    blocks: BlocksSchema.parse(parseJson(row.blocks_json)),
    severity: FeedSeveritySchema.parse(row.severity),
    facets: FeedEntryFacetsSchema.parse(parseJson(row.facets_json)),
    refs: FeedEntryRefsSchema.parse(parseJson(row.refs_json)),
    actorId: row.actor_id,
    actorKind: FeedActorKindSchema.parse(row.actor_kind),
    actorLabel: row.actor_label,
    targetFeedIds: TargetFeedIdsSchema.parse(parseJson(row.target_feed_ids_json)),
    dedupeKey: row.dedupe_key,
    occurredAt: row.occurred_at,
    createdAt: row.created_at,
    attachments,
  };
}

export function toFeedUserPrefsRecord(row: Selectable<FeedUserPrefsTable>): FeedUserPrefsRecord {
  return {
    orgId: row.org_id,
    actorId: row.actor_id,
    orderedFeedIds: parseIdList(row.order_json),
    hiddenFeedIds: parseIdList(row.hidden_feed_ids_json),
    updatedAt: row.updated_at,
  };
}

export function toAttachmentRecord(row: Selectable<FeedAttachmentsTable>): FeedAttachmentRecord {
  return {
    orgId: row.org_id,
    id: row.id,
    entryId: row.entry_id,
    name: row.name,
    mediaType: row.media_type,
    sizeBytes: Number(row.size_bytes),
    kind: FeedAttachmentKindSchema.parse(row.kind),
    path: row.path,
    createdAt: row.created_at,
  };
}

export function attachmentsFor(
  attachments: readonly FeedAttachmentRecord[],
  entryId: string,
): FeedAttachmentRecord[] {
  return attachments.filter((attachment) => attachment.entryId === entryId);
}
