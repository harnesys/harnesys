import type { FeedAttachmentRecord } from '../../domain/feeds/feed.ts';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import { toAttachmentRecord } from './feed-store.mapper.ts';
import { CHUNK_SIZE } from './feed-store.queries.ts';

export class FeedStoreAttachments {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
  ) {}

  async insertAttachment(record: FeedAttachmentRecord): Promise<FeedAttachmentRecord> {
    return await this.transactions.runInTransaction(
      record.orgId,
      async () => {
        await this.provider.openOrg(record.orgId);
        const row = await writeExecutorFor(record.orgId)
          .insertInto('feed_attachments')
          .values({
            org_id: record.orgId,
            id: record.id,
            entry_id: record.entryId,
            name: record.name,
            media_type: record.mediaType,
            size_bytes: record.sizeBytes,
            kind: record.kind,
            path: record.path,
            created_at: record.createdAt,
          })
          .returningAll()
          .executeTakeFirstOrThrow();
        return toAttachmentRecord(row);
      },
      'feed attachment insert',
    );
  }

  async findAttachment(
    orgId: string,
    entryId: string,
    attachmentId: string,
  ): Promise<FeedAttachmentRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.reader(orgId, session)
      .selectFrom('feed_attachments')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('entry_id', '=', entryId)
      .where('id', '=', attachmentId)
      .executeTakeFirst();
    return row === undefined ? undefined : toAttachmentRecord(row);
  }

  async listAttachments(
    orgId: string,
    entryIds: readonly string[],
  ): Promise<FeedAttachmentRecord[]> {
    const uniqueIds = [...new Set(entryIds)];
    if (uniqueIds.length === 0) {
      return [];
    }
    const session = await this.provider.openOrg(orgId);
    const reader = this.reader(orgId, session);
    const records: FeedAttachmentRecord[] = [];
    for (let index = 0; index < uniqueIds.length; index += CHUNK_SIZE) {
      const chunk = uniqueIds.slice(index, index + CHUNK_SIZE);
      const rows = await reader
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

  async deleteAttachment(orgId: string, entryId: string, attachmentId: string): Promise<boolean> {
    return await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const removed = await writeExecutorFor(orgId)
          .deleteFrom('feed_attachments')
          .where('org_id', '=', orgId)
          .where('entry_id', '=', entryId)
          .where('id', '=', attachmentId)
          .returning('id')
          .execute();
        return removed.length > 0;
      },
      'feed attachment delete',
    );
  }

  private reader(orgId: string, session: OrgSession) {
    return kyselyExecutorFor(orgId, session);
  }
}
