import type {
  FeedAttachmentRecord,
  FeedEntryAppendInput,
  FeedEntryAppendResult,
  FeedEntryListOptions,
  FeedEntryRecord,
} from '../../domain/feeds/feed.ts';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import { attachmentsFor, toAttachmentRecord, toEntryRecord } from './feed-store.mapper.ts';
import { CHUNK_SIZE, type OrgExecutor } from './feed-store.queries.ts';

export class FeedStoreEntries {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
  ) {}

  async appendEntry(input: FeedEntryAppendInput): Promise<FeedEntryAppendResult> {
    const { entry, feedIds } = input;
    return await this.transactions.runInTransaction(
      entry.orgId,
      async () => {
        await this.provider.openOrg(entry.orgId);
        const executor = writeExecutorFor(entry.orgId);
        const inserted = await executor
          .insertInto('feed_entries')
          .values({
            org_id: entry.orgId,
            id: entry.id,
            event_type: entry.eventType,
            category: entry.category,
            title: entry.title,
            body: entry.body,
            blocks_json: JSON.stringify(entry.blocks),
            severity: entry.severity,
            facets_json: JSON.stringify(entry.facets),
            refs_json: JSON.stringify(entry.refs),
            actor_id: entry.actorId,
            actor_kind: entry.actorKind,
            actor_label: entry.actorLabel,
            target_feed_ids_json: JSON.stringify(entry.targetFeedIds),
            dedupe_key: entry.dedupeKey,
            occurred_at: entry.occurredAt,
            created_at: entry.createdAt,
          })
          .onConflict((conflict) => conflict.columns(['org_id', 'dedupe_key']).doNothing())
          .returningAll()
          .executeTakeFirst();
        if (inserted === undefined) {
          const existing = await executor
            .selectFrom('feed_entries')
            .selectAll()
            .where('org_id', '=', entry.orgId)
            .where('dedupe_key', '=', entry.dedupeKey)
            .executeTakeFirstOrThrow();
          const attachments = await this.loadAttachments(executor, entry.orgId, [existing.id]);
          return {
            entry: toEntryRecord(existing, attachmentsFor(attachments, existing.id)),
            created: false,
            deliveredFeedIds: [],
          };
        }
        const uniqueFeedIds = [...new Set(feedIds)];
        await this.insertFeedItems(executor, entry.orgId, uniqueFeedIds, entry.id, entry.createdAt);
        const attachments = await this.loadAttachments(executor, entry.orgId, [entry.id]);
        return {
          entry: toEntryRecord(inserted, attachmentsFor(attachments, entry.id)),
          created: true,
          deliveredFeedIds: uniqueFeedIds,
        };
      },
      'feed entry append',
    );
  }

  async findEntry(orgId: string, entryId: string): Promise<FeedEntryRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const reader = this.reader(orgId, session);
    const row = await reader
      .selectFrom('feed_entries')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', entryId)
      .executeTakeFirst();
    if (row === undefined) {
      return undefined;
    }
    const attachments = await this.loadAttachments(reader, orgId, [row.id]);
    return toEntryRecord(row, attachmentsFor(attachments, row.id));
  }

  async findEntryByDedupeKey(
    orgId: string,
    dedupeKey: string,
  ): Promise<FeedEntryRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const reader = this.reader(orgId, session);
    const row = await reader
      .selectFrom('feed_entries')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('dedupe_key', '=', dedupeKey)
      .executeTakeFirst();
    if (row === undefined) {
      return undefined;
    }
    const attachments = await this.loadAttachments(reader, orgId, [row.id]);
    return toEntryRecord(row, attachmentsFor(attachments, row.id));
  }

  async listEntryFeedIds(orgId: string, entryId: string): Promise<string[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('feed_items')
      .select('feed_id')
      .where('org_id', '=', orgId)
      .where('entry_id', '=', entryId)
      .execute();
    return rows.map((row) => row.feed_id);
  }

  async listFeedEntries(
    orgId: string,
    feedId: string,
    options: FeedEntryListOptions,
  ): Promise<FeedEntryRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const reader = this.reader(orgId, session);
    let query = reader
      .selectFrom('feed_items')
      .innerJoin('feed_entries', (join) =>
        join
          .onRef('feed_entries.org_id', '=', 'feed_items.org_id')
          .onRef('feed_entries.id', '=', 'feed_items.entry_id'),
      )
      .selectAll('feed_entries')
      .where('feed_items.org_id', '=', orgId)
      .where('feed_items.feed_id', '=', feedId);
    if (options.cursor !== undefined) {
      const cursor = options.cursor;
      query = query.where((eb) =>
        eb.or([
          eb('feed_entries.occurred_at', '<', cursor.occurredAt),
          eb.and([
            eb('feed_entries.occurred_at', '=', cursor.occurredAt),
            eb('feed_entries.id', '<', cursor.id),
          ]),
        ]),
      );
    }
    const rows = await query
      .orderBy('feed_entries.occurred_at', 'desc')
      .orderBy('feed_entries.id', 'desc')
      .limit(options.limit)
      .execute();
    const attachments = await this.loadAttachments(
      reader,
      orgId,
      rows.map((row) => row.id),
    );
    return rows.map((row) => toEntryRecord(row, attachmentsFor(attachments, row.id)));
  }

  async listRecentEntries(orgId: string, limit: number): Promise<FeedEntryRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const reader = this.reader(orgId, session);
    const rows = await reader
      .selectFrom('feed_entries')
      .selectAll()
      .where('org_id', '=', orgId)
      .orderBy('occurred_at', 'desc')
      .orderBy('id', 'desc')
      .limit(limit)
      .execute();
    const attachments = await this.loadAttachments(
      reader,
      orgId,
      rows.map((row) => row.id),
    );
    return rows.map((row) => toEntryRecord(row, attachmentsFor(attachments, row.id)));
  }

  async replaceFeedItems(
    orgId: string,
    feedId: string,
    entryIds: readonly string[],
  ): Promise<void> {
    await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        await executor
          .deleteFrom('feed_items')
          .where('org_id', '=', orgId)
          .where('feed_id', '=', feedId)
          .execute();
        const uniqueEntryIds = [...new Set(entryIds)];
        const now = new Date().toISOString();
        for (let index = 0; index < uniqueEntryIds.length; index += CHUNK_SIZE) {
          const chunk = uniqueEntryIds.slice(index, index + CHUNK_SIZE);
          await executor
            .insertInto('feed_items')
            .values(
              chunk.map((entryId) => ({
                org_id: orgId,
                feed_id: feedId,
                entry_id: entryId,
                created_at: now,
              })),
            )
            .onConflict((conflict) =>
              conflict.columns(['org_id', 'feed_id', 'entry_id']).doNothing(),
            )
            .execute();
        }
      },
      'feed items replace',
    );
  }

  private async insertFeedItems(
    executor: OrgExecutor,
    orgId: string,
    feedIds: readonly string[],
    entryId: string,
    createdAt: string,
  ): Promise<void> {
    for (let index = 0; index < feedIds.length; index += CHUNK_SIZE) {
      const chunk = feedIds.slice(index, index + CHUNK_SIZE);
      if (chunk.length === 0) {
        continue;
      }
      await executor
        .insertInto('feed_items')
        .values(
          chunk.map((feedId) => ({
            org_id: orgId,
            feed_id: feedId,
            entry_id: entryId,
            created_at: createdAt,
          })),
        )
        .onConflict((conflict) => conflict.columns(['org_id', 'feed_id', 'entry_id']).doNothing())
        .execute();
    }
  }

  private async loadAttachments(
    executor: OrgExecutor,
    orgId: string,
    entryIds: readonly string[],
  ): Promise<FeedAttachmentRecord[]> {
    const uniqueIds = [...new Set(entryIds)];
    if (uniqueIds.length === 0) {
      return [];
    }
    const records: FeedAttachmentRecord[] = [];
    for (let index = 0; index < uniqueIds.length; index += CHUNK_SIZE) {
      const chunk = uniqueIds.slice(index, index + CHUNK_SIZE);
      const rows = await executor
        .selectFrom('feed_attachments')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('entry_id', 'in', chunk)
        .orderBy('created_at', 'asc')
        .orderBy('id', 'asc')
        .execute();
      records.push(...rows.map(toAttachmentRecord));
    }
    return records;
  }

  private reader(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}
