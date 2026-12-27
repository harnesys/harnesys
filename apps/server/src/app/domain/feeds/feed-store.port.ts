import type {
  FeedAttachmentRecord,
  FeedCreateRecordInput,
  FeedEntryAppendInput,
  FeedEntryAppendResult,
  FeedEntryListOptions,
  FeedEntryRecord,
  FeedPatch,
  FeedReadRecord,
  FeedRecord,
  FeedSummaryRecord,
  FeedUserPrefsInput,
  FeedUserPrefsRecord,
} from './feed.ts';

export interface FeedListOptions {
  includeArchived?: boolean;
}

export abstract class FeedStorePort {
  abstract listFeeds(
    orgId: string,
    viewerActorId: string,
    options?: FeedListOptions,
  ): Promise<FeedSummaryRecord[]>;
  abstract listAllFeeds(orgId: string): Promise<FeedRecord[]>;
  abstract findFeed(orgId: string, feedId: string): Promise<FeedRecord | undefined>;
  abstract insertFeed(record: FeedCreateRecordInput): Promise<FeedRecord>;
  abstract updateFeed(
    orgId: string,
    feedId: string,
    patch: FeedPatch,
  ): Promise<FeedRecord | undefined>;
  abstract deleteFeed(orgId: string, feedId: string): Promise<boolean>;

  abstract markRead(
    orgId: string,
    feedId: string,
    actorId: string,
    readAt: string,
    updatedAt: string,
  ): Promise<void>;
  abstract findRead(
    orgId: string,
    feedId: string,
    actorId: string,
  ): Promise<FeedReadRecord | undefined>;

  abstract findFeedPrefs(orgId: string, actorId: string): Promise<FeedUserPrefsRecord | undefined>;
  abstract saveFeedPrefs(
    orgId: string,
    actorId: string,
    prefs: FeedUserPrefsInput,
  ): Promise<FeedUserPrefsRecord>;

  abstract appendEntry(input: FeedEntryAppendInput): Promise<FeedEntryAppendResult>;
  abstract findEntry(orgId: string, entryId: string): Promise<FeedEntryRecord | undefined>;
  abstract findEntryByDedupeKey(
    orgId: string,
    dedupeKey: string,
  ): Promise<FeedEntryRecord | undefined>;
  abstract listEntryFeedIds(orgId: string, entryId: string): Promise<string[]>;
  abstract listFeedEntries(
    orgId: string,
    feedId: string,
    options: FeedEntryListOptions,
  ): Promise<FeedEntryRecord[]>;
  abstract listRecentEntries(orgId: string, limit: number): Promise<FeedEntryRecord[]>;
  abstract replaceFeedItems(
    orgId: string,
    feedId: string,
    entryIds: readonly string[],
  ): Promise<void>;

  abstract insertAttachment(record: FeedAttachmentRecord): Promise<FeedAttachmentRecord>;
  abstract findAttachment(
    orgId: string,
    entryId: string,
    attachmentId: string,
  ): Promise<FeedAttachmentRecord | undefined>;
  abstract listAttachments(
    orgId: string,
    entryIds: readonly string[],
  ): Promise<FeedAttachmentRecord[]>;
  abstract deleteAttachment(orgId: string, entryId: string, attachmentId: string): Promise<boolean>;
}
