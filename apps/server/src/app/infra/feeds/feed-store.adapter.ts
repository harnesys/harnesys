import { Injectable } from '@harnesys/brix';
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
} from '../../domain/feeds/feed.ts';
import { type FeedListOptions, FeedStorePort } from '../../domain/feeds/feed-store.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { FeedStoreAttachments } from './feed-store.attachments.ts';
import { FeedStoreEntries } from './feed-store.entries.ts';
import { FeedStoreFeeds } from './feed-store.feeds.ts';

@Injectable()
export class FeedStoreAdapter extends FeedStorePort {
  private readonly feeds: FeedStoreFeeds;
  private readonly entries: FeedStoreEntries;
  private readonly attachments: FeedStoreAttachments;

  constructor(provider: PersistenceProvider, transactions: OrgTransactionPort) {
    super();
    this.feeds = new FeedStoreFeeds(provider, transactions);
    this.entries = new FeedStoreEntries(provider, transactions);
    this.attachments = new FeedStoreAttachments(provider, transactions);
  }

  override listFeeds(
    orgId: string,
    viewerActorId: string,
    options?: FeedListOptions,
  ): Promise<FeedSummaryRecord[]> {
    return this.feeds.listFeeds(orgId, viewerActorId, options);
  }

  override listAllFeeds(orgId: string): Promise<FeedRecord[]> {
    return this.feeds.listAllFeeds(orgId);
  }

  override findFeed(orgId: string, feedId: string): Promise<FeedRecord | undefined> {
    return this.feeds.findFeed(orgId, feedId);
  }

  override insertFeed(record: FeedCreateRecordInput): Promise<FeedRecord> {
    return this.feeds.insertFeed(record);
  }

  override updateFeed(
    orgId: string,
    feedId: string,
    patch: FeedPatch,
  ): Promise<FeedRecord | undefined> {
    return this.feeds.updateFeed(orgId, feedId, patch);
  }

  override deleteFeed(orgId: string, feedId: string): Promise<boolean> {
    return this.feeds.deleteFeed(orgId, feedId);
  }

  override markRead(
    orgId: string,
    feedId: string,
    actorId: string,
    readAt: string,
    updatedAt: string,
  ): Promise<void> {
    return this.feeds.markRead(orgId, feedId, actorId, readAt, updatedAt);
  }

  override findRead(
    orgId: string,
    feedId: string,
    actorId: string,
  ): Promise<FeedReadRecord | undefined> {
    return this.feeds.findRead(orgId, feedId, actorId);
  }

  override findFeedPrefs(orgId: string, actorId: string): Promise<FeedUserPrefsRecord | undefined> {
    return this.feeds.findFeedPrefs(orgId, actorId);
  }

  override saveFeedPrefs(
    orgId: string,
    actorId: string,
    prefs: FeedUserPrefsInput,
  ): Promise<FeedUserPrefsRecord> {
    return this.feeds.saveFeedPrefs(orgId, actorId, prefs);
  }

  override appendEntry(input: FeedEntryAppendInput): Promise<FeedEntryAppendResult> {
    return this.entries.appendEntry(input);
  }

  override findEntry(orgId: string, entryId: string): Promise<FeedEntryRecord | undefined> {
    return this.entries.findEntry(orgId, entryId);
  }

  override findEntryByDedupeKey(
    orgId: string,
    dedupeKey: string,
  ): Promise<FeedEntryRecord | undefined> {
    return this.entries.findEntryByDedupeKey(orgId, dedupeKey);
  }

  override listEntryFeedIds(orgId: string, entryId: string): Promise<string[]> {
    return this.entries.listEntryFeedIds(orgId, entryId);
  }

  override listFeedEntries(
    orgId: string,
    feedId: string,
    options: FeedEntryListOptions,
  ): Promise<FeedEntryRecord[]> {
    return this.entries.listFeedEntries(orgId, feedId, options);
  }

  override listRecentEntries(orgId: string, limit: number): Promise<FeedEntryRecord[]> {
    return this.entries.listRecentEntries(orgId, limit);
  }

  override replaceFeedItems(
    orgId: string,
    feedId: string,
    entryIds: readonly string[],
  ): Promise<void> {
    return this.entries.replaceFeedItems(orgId, feedId, entryIds);
  }

  override insertAttachment(record: FeedAttachmentRecord): Promise<FeedAttachmentRecord> {
    return this.attachments.insertAttachment(record);
  }

  override findAttachment(
    orgId: string,
    entryId: string,
    attachmentId: string,
  ): Promise<FeedAttachmentRecord | undefined> {
    return this.attachments.findAttachment(orgId, entryId, attachmentId);
  }

  override listAttachments(
    orgId: string,
    entryIds: readonly string[],
  ): Promise<FeedAttachmentRecord[]> {
    return this.attachments.listAttachments(orgId, entryIds);
  }

  override deleteAttachment(
    orgId: string,
    entryId: string,
    attachmentId: string,
  ): Promise<boolean> {
    return this.attachments.deleteAttachment(orgId, entryId, attachmentId);
  }
}
