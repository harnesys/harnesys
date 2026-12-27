import { FeedEntryFacetsSchema, FeedEntryRefsSchema } from '@harnesys/contracts';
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
import type { FeedChangedEvent } from '../../domain/feeds/feed-notifier.port.ts';
import { FeedNotifierPort } from '../../domain/feeds/feed-notifier.port.ts';
import { type FeedListOptions, FeedStorePort } from '../../domain/feeds/feed-store.port.ts';
import { facetsOf } from './feeds.use-case.fixtures.ts';

export const ORG = 'org-1';
export const ALICE = 'actor-alice';
export const BOB = 'actor-bob';

type MaybeEntry = FeedEntryRecord | undefined;

export class MemoryFeedStore extends FeedStorePort {
  readonly feeds = new Map<string, FeedRecord>();
  readonly entries = new Map<string, FeedEntryRecord>();
  readonly items: { orgId: string; feedId: string; entryId: string; createdAt: string }[] = [];
  readonly reads = new Map<string, FeedReadRecord>();
  readonly prefs = new Map<string, FeedUserPrefsRecord>();
  readonly attachments = new Map<string, FeedAttachmentRecord>();

  override async listFeeds(orgId: string, viewerActorId: string, options: FeedListOptions = {}) {
    const result: FeedSummaryRecord[] = [];
    const orderedFeeds = [...this.feeds.values()].sort(
      (left, right) =>
        left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id),
    );
    for (const feed of orderedFeeds) {
      if (
        feed.orgId !== orgId ||
        (feed.visibility === 'personal' && feed.ownerActorId !== viewerActorId) ||
        (options.includeArchived !== true && feed.archivedAt !== null)
      ) {
        continue;
      }
      const read = await this.findRead(orgId, feed.id, viewerActorId);
      const entryIds = this.items
        .filter((item) => item.orgId === orgId && item.feedId === feed.id)
        .map((item) => item.entryId);
      const entries = entryIds
        .map((id) => this.entries.get(`${orgId}:${id}`))
        .filter((entry): entry is FeedEntryRecord => entry !== undefined);
      const unreadCount = entries.filter(
        (entry) => read === undefined || entry.createdAt > read.lastReadAt,
      ).length;
      const lastEntryAt =
        entries.length === 0
          ? null
          : (entries
              .map((entry) => entry.occurredAt)
              .sort()
              .at(-1) ?? null);
      result.push({ ...feed, unreadCount, lastEntryAt });
    }
    return result;
  }
  override async listAllFeeds(orgId: string): Promise<FeedRecord[]> {
    return [...this.feeds.values()].filter((feed) => feed.orgId === orgId);
  }

  override async findFeed(orgId: string, feedId: string): Promise<FeedRecord | undefined> {
    const feed = this.feeds.get(`${orgId}:${feedId}`);
    return feed === undefined ? undefined : { ...feed };
  }

  override async insertFeed(record: FeedCreateRecordInput): Promise<FeedRecord> {
    const stored: FeedRecord = { ...record };
    this.feeds.set(`${record.orgId}:${record.id}`, stored);
    return { ...stored };
  }
  override async updateFeed(
    orgId: string,
    feedId: string,
    patch: FeedPatch,
  ): Promise<FeedRecord | undefined> {
    const key = `${orgId}:${feedId}`;
    const existing = this.feeds.get(key);
    if (existing === undefined) {
      return undefined;
    }
    const updated: FeedRecord = { ...existing, ...patch, updatedAt: patch.updatedAt };
    this.feeds.set(key, updated);
    return { ...updated };
  }

  override async deleteFeed(orgId: string, feedId: string): Promise<boolean> {
    const removed = this.feeds.delete(`${orgId}:${feedId}`);
    for (let index = this.items.length - 1; index >= 0; index -= 1) {
      const item = this.items[index];
      if (item !== undefined && item.orgId === orgId && item.feedId === feedId) {
        this.items.splice(index, 1);
      }
    }
    for (const key of [...this.reads.keys()]) {
      if (key.startsWith(`${orgId}:${feedId}:`)) {
        this.reads.delete(key);
      }
    }
    return removed;
  }

  override async markRead(
    orgId: string,
    feedId: string,
    actorId: string,
    readAt: string,
    updatedAt: string,
  ): Promise<void> {
    const key = `${orgId}:${feedId}:${actorId}`;
    const existing = this.reads.get(key);
    const nextReadAt =
      existing !== undefined && existing.lastReadAt > readAt ? existing.lastReadAt : readAt;
    this.reads.set(key, { orgId, feedId, actorId, lastReadAt: nextReadAt, updatedAt });
  }

  override async findRead(
    orgId: string,
    feedId: string,
    actorId: string,
  ): Promise<FeedReadRecord | undefined> {
    return this.reads.get(`${orgId}:${feedId}:${actorId}`);
  }

  override async findFeedPrefs(
    orgId: string,
    actorId: string,
  ): Promise<FeedUserPrefsRecord | undefined> {
    const record = this.prefs.get(`${orgId}:${actorId}`);
    return record === undefined
      ? undefined
      : {
          ...record,
          orderedFeedIds: [...record.orderedFeedIds],
          hiddenFeedIds: [...record.hiddenFeedIds],
        };
  }

  override async saveFeedPrefs(
    orgId: string,
    actorId: string,
    prefs: FeedUserPrefsInput,
  ): Promise<FeedUserPrefsRecord> {
    const record: FeedUserPrefsRecord = {
      orgId,
      actorId,
      orderedFeedIds: [...prefs.orderedFeedIds],
      hiddenFeedIds: [...prefs.hiddenFeedIds],
      updatedAt: prefs.updatedAt,
    };
    this.prefs.set(`${orgId}:${actorId}`, record);
    return {
      ...record,
      orderedFeedIds: [...record.orderedFeedIds],
      hiddenFeedIds: [...record.hiddenFeedIds],
    };
  }

  override async appendEntry(input: FeedEntryAppendInput): Promise<FeedEntryAppendResult> {
    const existing = [...this.entries.values()].find(
      (entry) => entry.orgId === input.entry.orgId && entry.dedupeKey === input.entry.dedupeKey,
    );
    if (existing !== undefined) {
      return { entry: this.withAttachments(existing), created: false, deliveredFeedIds: [] };
    }
    const stored = { ...input.entry };
    this.entries.set(`${stored.orgId}:${stored.id}`, stored);
    const deliveredFeedIds = [...new Set(input.feedIds)];
    for (const feedId of deliveredFeedIds) {
      this.items.push({
        orgId: stored.orgId,
        feedId,
        entryId: stored.id,
        createdAt: stored.createdAt,
      });
    }
    return { entry: this.withAttachments(stored), created: true, deliveredFeedIds };
  }

  override async findEntry(orgId: string, entryId: string): Promise<FeedEntryRecord | undefined> {
    const entry = this.entries.get(`${orgId}:${entryId}`);
    return entry === undefined ? undefined : this.withAttachments(entry);
  }

  override async findEntryByDedupeKey(orgId: string, dedupeKey: string): Promise<MaybeEntry> {
    const entry = [...this.entries.values()].find(
      (candidate) => candidate.orgId === orgId && candidate.dedupeKey === dedupeKey,
    );
    return entry === undefined ? undefined : this.withAttachments(entry);
  }

  override async listEntryFeedIds(orgId: string, entryId: string): Promise<string[]> {
    return this.items
      .filter((item) => item.orgId === orgId && item.entryId === entryId)
      .map((item) => item.feedId);
  }

  override async listFeedEntries(
    orgId: string,
    feedId: string,
    options: FeedEntryListOptions,
  ): Promise<FeedEntryRecord[]> {
    const entryIds = this.items
      .filter((item) => item.orgId === orgId && item.feedId === feedId)
      .map((item) => item.entryId);
    return entryIds
      .map((id) => this.entries.get(`${orgId}:${id}`))
      .filter((entry): entry is FeedEntryRecord => entry !== undefined)
      .filter((entry) => {
        if (options.cursor === undefined) {
          return true;
        }
        return (
          entry.occurredAt < options.cursor.occurredAt ||
          (entry.occurredAt === options.cursor.occurredAt && entry.id < options.cursor.id)
        );
      })
      .sort(
        (left, right) =>
          right.occurredAt.localeCompare(left.occurredAt) || right.id.localeCompare(left.id),
      )
      .slice(0, options.limit)
      .map((entry) => this.withAttachments(entry));
  }

  override async listRecentEntries(orgId: string, limit: number): Promise<FeedEntryRecord[]> {
    return [...this.entries.values()]
      .filter((entry) => entry.orgId === orgId)
      .sort(
        (left, right) =>
          right.occurredAt.localeCompare(left.occurredAt) || right.id.localeCompare(left.id),
      )
      .slice(0, limit)
      .map((entry) => this.withAttachments(entry));
  }

  override async replaceFeedItems(
    orgId: string,
    feedId: string,
    entryIds: readonly string[],
  ): Promise<void> {
    for (let index = this.items.length - 1; index >= 0; index -= 1) {
      const item = this.items[index];
      if (item !== undefined && item.orgId === orgId && item.feedId === feedId) {
        this.items.splice(index, 1);
      }
    }
    const now = new Date().toISOString();
    for (const entryId of [...new Set(entryIds)]) {
      this.items.push({ orgId, feedId, entryId, createdAt: now });
    }
  }

  override async insertAttachment(record: FeedAttachmentRecord): Promise<FeedAttachmentRecord> {
    this.attachments.set(`${record.orgId}:${record.id}`, record);
    return record;
  }

  override async findAttachment(
    orgId: string,
    entryId: string,
    attachmentId: string,
  ): Promise<FeedAttachmentRecord | undefined> {
    const record = this.attachments.get(`${orgId}:${attachmentId}`);
    return record?.entryId === entryId ? record : undefined;
  }

  override async listAttachments(
    orgId: string,
    entryIds: readonly string[],
  ): Promise<FeedAttachmentRecord[]> {
    const ids = new Set(entryIds);
    return [...this.attachments.values()].filter(
      (record) => record.orgId === orgId && ids.has(record.entryId),
    );
  }

  override async deleteAttachment(
    orgId: string,
    entryId: string,
    attachmentId: string,
  ): Promise<boolean> {
    const key = `${orgId}:${attachmentId}`;
    const existing = this.attachments.get(key);
    if (existing === undefined || existing.entryId !== entryId) {
      return false;
    }
    this.attachments.delete(key);
    return true;
  }

  seedEntry(patch: Partial<FeedEntryRecord> = {}): FeedEntryRecord {
    const facets = FeedEntryFacetsSchema.parse({
      ...facetsOf('issue.created', 'issues', 'info'),
      ...patch.facets,
    });
    const sequence = this.entries.size + 1;
    const occurredAt = `2026-01-01T00:00:0${sequence}.000Z`;
    const entry: FeedEntryRecord = {
      orgId: ORG,
      id: `entry-${sequence}`,
      eventType: facets.eventType,
      category: facets.category,
      title: `Entry ${sequence}`,
      body: '',
      blocks: [],
      severity: facets.severity,
      facets,
      refs: FeedEntryRefsSchema.parse({}),
      actorId: null,
      actorKind: 'system',
      actorLabel: 'System',
      targetFeedIds: [],
      dedupeKey: `seed:${sequence}`,
      occurredAt,
      createdAt: occurredAt,
      attachments: [],
      ...patch,
    };
    this.entries.set(`${entry.orgId}:${entry.id}`, entry);
    return entry;
  }

  private withAttachments(entry: FeedEntryRecord): FeedEntryRecord {
    const attachments = [...this.attachments.values()].filter(
      (a) => a.orgId === entry.orgId && a.entryId === entry.id,
    );
    return { ...entry, attachments };
  }
}

export class RecordingNotifier extends FeedNotifierPort {
  readonly events: FeedChangedEvent[] = [];
  override changed(event: FeedChangedEvent): void {
    this.events.push(event);
  }
}
