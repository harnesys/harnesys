import type {
  FeedCreateRecordInput,
  FeedPatch,
  FeedReadRecord,
  FeedRecord,
  FeedSummaryRecord,
  FeedUserPrefsInput,
  FeedUserPrefsRecord,
} from '../../domain/feeds/feed.ts';
import type { FeedListOptions } from '../../domain/feeds/feed-store.port.ts';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { FeedsTable } from '../persistence/schema/org-db.feeds.ts';
import { serializeRule, toFeedRecord, toFeedUserPrefsRecord } from './feed-store.mapper.ts';
import type { OrgExecutor } from './feed-store.queries.ts';

export class FeedStoreFeeds {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
  ) {}

  async listFeeds(
    orgId: string,
    viewerActorId: string,
    options: FeedListOptions = {},
  ): Promise<FeedSummaryRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const reader = this.reader(orgId, session);
    let query = reader
      .selectFrom('feeds')
      .selectAll()
      .where('org_id', '=', orgId)
      .where((eb) =>
        eb.or([eb('visibility', '=', 'org'), eb('owner_actor_id', '=', viewerActorId)]),
      );
    if (options.includeArchived !== true) {
      query = query.where('archived_at', 'is', null);
    }
    const rows = await query.orderBy('created_at', 'asc').orderBy('id', 'asc').execute();
    const summaries: FeedSummaryRecord[] = [];
    for (const row of rows) {
      const feed = toFeedRecord(row);
      const read = await reader
        .selectFrom('feed_reads')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('feed_id', '=', feed.id)
        .where('actor_id', '=', viewerActorId)
        .executeTakeFirst();
      let countQuery = reader
        .selectFrom('feed_items')
        .innerJoin('feed_entries', (join) =>
          join
            .onRef('feed_entries.org_id', '=', 'feed_items.org_id')
            .onRef('feed_entries.id', '=', 'feed_items.entry_id'),
        )
        .select((eb) => eb.fn.countAll().as('total'))
        .where('feed_items.org_id', '=', orgId)
        .where('feed_items.feed_id', '=', feed.id);
      if (read !== undefined) {
        countQuery = countQuery.where('feed_entries.created_at', '>', read.last_read_at);
      }
      const countRow = await countQuery.executeTakeFirst();
      const lastRow = await reader
        .selectFrom('feed_items')
        .innerJoin('feed_entries', (join) =>
          join
            .onRef('feed_entries.org_id', '=', 'feed_items.org_id')
            .onRef('feed_entries.id', '=', 'feed_items.entry_id'),
        )
        .select('feed_entries.occurred_at')
        .where('feed_items.org_id', '=', orgId)
        .where('feed_items.feed_id', '=', feed.id)
        .orderBy('feed_entries.occurred_at', 'desc')
        .orderBy('feed_entries.id', 'desc')
        .limit(1)
        .executeTakeFirst();
      summaries.push({
        ...feed,
        unreadCount: Number(countRow?.total ?? 0),
        lastEntryAt: lastRow?.occurred_at ?? null,
      });
    }
    return summaries;
  }

  async listAllFeeds(orgId: string): Promise<FeedRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('feeds')
      .selectAll()
      .where('org_id', '=', orgId)
      .orderBy('created_at', 'asc')
      .orderBy('id', 'asc')
      .execute();
    return rows.map(toFeedRecord);
  }

  async findFeed(orgId: string, feedId: string): Promise<FeedRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.reader(orgId, session)
      .selectFrom('feeds')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', feedId)
      .executeTakeFirst();
    return row === undefined ? undefined : toFeedRecord(row);
  }

  async insertFeed(record: FeedCreateRecordInput): Promise<FeedRecord> {
    return await this.transactions.runInTransaction(
      record.orgId,
      async () => {
        await this.provider.openOrg(record.orgId);
        const row = await writeExecutorFor(record.orgId)
          .insertInto('feeds')
          .values({
            org_id: record.orgId,
            id: record.id,
            name: record.name,
            description: record.description,
            icon: record.icon,
            color: record.color,
            visibility: record.visibility,
            owner_actor_id: record.ownerActorId,
            rules_json: serializeRule(record.rules),
            created_at: record.createdAt,
            updated_at: record.updatedAt,
            archived_at: record.archivedAt,
          })
          .returningAll()
          .executeTakeFirstOrThrow();
        return toFeedRecord(row);
      },
      'feed insert',
    );
  }

  async updateFeed(
    orgId: string,
    feedId: string,
    patch: FeedPatch,
  ): Promise<FeedRecord | undefined> {
    return await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const values: Partial<FeedsTable> = { updated_at: patch.updatedAt };
        if (patch.name !== undefined) {
          values.name = patch.name;
        }
        if (patch.description !== undefined) {
          values.description = patch.description;
        }
        if (patch.icon !== undefined) {
          values.icon = patch.icon;
        }
        if (patch.color !== undefined) {
          values.color = patch.color;
        }
        if (patch.rules !== undefined) {
          values.rules_json = serializeRule(patch.rules);
        }
        if (patch.archivedAt !== undefined) {
          values.archived_at = patch.archivedAt;
        }
        const row = await writeExecutorFor(orgId)
          .updateTable('feeds')
          .set(values)
          .where('org_id', '=', orgId)
          .where('id', '=', feedId)
          .returningAll()
          .executeTakeFirst();
        return row === undefined ? undefined : toFeedRecord(row);
      },
      'feed update',
    );
  }

  async deleteFeed(orgId: string, feedId: string): Promise<boolean> {
    return await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const removed = await executor
          .deleteFrom('feeds')
          .where('org_id', '=', orgId)
          .where('id', '=', feedId)
          .returning('id')
          .execute();
        if (removed.length === 0) {
          return false;
        }
        await executor
          .deleteFrom('feed_items')
          .where('org_id', '=', orgId)
          .where('feed_id', '=', feedId)
          .execute();
        await executor
          .deleteFrom('feed_reads')
          .where('org_id', '=', orgId)
          .where('feed_id', '=', feedId)
          .execute();
        return true;
      },
      'feed delete',
    );
  }

  async markRead(
    orgId: string,
    feedId: string,
    actorId: string,
    readAt: string,
    updatedAt: string,
  ): Promise<void> {
    await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .insertInto('feed_reads')
          .values({
            org_id: orgId,
            feed_id: feedId,
            actor_id: actorId,
            last_read_at: readAt,
            updated_at: updatedAt,
          })
          .onConflict((conflict) =>
            conflict.columns(['org_id', 'feed_id', 'actor_id']).doUpdateSet({
              last_read_at: readAt,
              updated_at: updatedAt,
            }),
          )
          .execute();
      },
      'feed mark read',
    );
  }

  async findRead(
    orgId: string,
    feedId: string,
    actorId: string,
  ): Promise<FeedReadRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.reader(orgId, session)
      .selectFrom('feed_reads')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('feed_id', '=', feedId)
      .where('actor_id', '=', actorId)
      .executeTakeFirst();
    return row === undefined
      ? undefined
      : {
          orgId: row.org_id,
          feedId: row.feed_id,
          actorId: row.actor_id,
          lastReadAt: row.last_read_at,
          updatedAt: row.updated_at,
        };
  }

  async findFeedPrefs(orgId: string, actorId: string): Promise<FeedUserPrefsRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.reader(orgId, session)
      .selectFrom('feed_user_prefs')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('actor_id', '=', actorId)
      .executeTakeFirst();
    return row === undefined ? undefined : toFeedUserPrefsRecord(row);
  }

  async saveFeedPrefs(
    orgId: string,
    actorId: string,
    prefs: FeedUserPrefsInput,
  ): Promise<FeedUserPrefsRecord> {
    return await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const hiddenJson = JSON.stringify(prefs.hiddenFeedIds);
        const orderJson = JSON.stringify(prefs.orderedFeedIds);
        await writeExecutorFor(orgId)
          .insertInto('feed_user_prefs')
          .values({
            org_id: orgId,
            actor_id: actorId,
            hidden_feed_ids_json: hiddenJson,
            order_json: orderJson,
            updated_at: prefs.updatedAt,
          })
          .onConflict((conflict) =>
            conflict.columns(['org_id', 'actor_id']).doUpdateSet({
              hidden_feed_ids_json: hiddenJson,
              order_json: orderJson,
              updated_at: prefs.updatedAt,
            }),
          )
          .execute();
        return {
          orgId,
          actorId,
          orderedFeedIds: [...prefs.orderedFeedIds],
          hiddenFeedIds: [...prefs.hiddenFeedIds],
          updatedAt: prefs.updatedAt,
        };
      },
      'feed prefs save',
    );
  }

  private reader(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}
