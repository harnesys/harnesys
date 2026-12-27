import type {
  FeedActorKind,
  FeedAttachmentKind,
  FeedBlock,
  FeedEntryFacets,
  FeedEntryRefs,
  FeedRule,
  FeedSeverity,
  FeedVisibility,
} from '@harnesys/contracts';

export interface FeedRecord {
  orgId: string;
  id: string;
  name: string;
  description: string;
  icon: string;
  color: string | null;
  visibility: FeedVisibility;
  ownerActorId: string | null;
  rules: FeedRule;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface FeedSummaryRecord extends FeedRecord {
  unreadCount: number;
  lastEntryAt: string | null;
}

export interface FeedPatch {
  name?: string;
  description?: string;
  icon?: string;
  color?: string | null;
  rules?: FeedRule;
  archivedAt?: string | null;
  updatedAt: string;
}

export interface FeedReadRecord {
  orgId: string;
  feedId: string;
  actorId: string;
  lastReadAt: string;
  updatedAt: string;
}

export interface FeedUserPrefsRecord {
  orgId: string;
  actorId: string;
  orderedFeedIds: string[];
  hiddenFeedIds: string[];
  updatedAt: string;
}

export type FeedUserPrefsInput = Omit<FeedUserPrefsRecord, 'orgId' | 'actorId'>;

export interface FeedEntryRecord {
  orgId: string;
  id: string;
  eventType: string;
  category: string;
  title: string;
  body: string;
  blocks: FeedBlock[];
  severity: FeedSeverity;
  facets: FeedEntryFacets;
  refs: FeedEntryRefs;
  actorId: string | null;
  actorKind: FeedActorKind;
  actorLabel: string;
  /** Feed ids explicitly targeted at publish time; empty for rule-matched entries. */
  targetFeedIds: string[];
  dedupeKey: string;
  occurredAt: string;
  createdAt: string;
  attachments: FeedAttachmentRecord[];
}

export interface FeedAttachmentRecord {
  orgId: string;
  id: string;
  entryId: string;
  name: string;
  mediaType: string;
  sizeBytes: number;
  kind: FeedAttachmentKind;
  path: string;
  createdAt: string;
}

export interface FeedEntryAppendInput {
  entry: FeedEntryRecord;
  feedIds: readonly string[];
}

export interface FeedEntryAppendResult {
  entry: FeedEntryRecord;
  created: boolean;
  deliveredFeedIds: string[];
}

export interface FeedCursor {
  occurredAt: string;
  id: string;
}

export interface FeedEntryListOptions {
  limit: number;
  cursor?: FeedCursor;
}

export interface FeedCreateRecordInput {
  orgId: string;
  id: string;
  name: string;
  description: string;
  icon: string;
  color: string | null;
  visibility: FeedVisibility;
  ownerActorId: string | null;
  rules: FeedRule;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}
