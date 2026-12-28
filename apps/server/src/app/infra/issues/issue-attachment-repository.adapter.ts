import { Injectable } from '@harnesys/brix';
import type { IssueAttachmentKind } from '@harnesys/contracts';
import { type Kysely, sql, type Transaction } from 'kysely';
import type { IssueAttachmentMediaKind, IssueAttachmentRecord } from '../../domain/issue/issue.ts';
import {
  type IssueAttachmentCount,
  IssueAttachmentRepositoryPort,
} from '../../domain/issue/issue-attachment-repository.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { IssueAttachmentsTable, OrgDB } from '../persistence/schema/org-db.ts';
import { chunkSqlValues } from '../persistence/sql-in-chunks.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type AttachmentRow = IssueAttachmentsTable;

@Injectable()
export class IssueAttachmentRepositoryAdapter extends IssueAttachmentRepositoryPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async listByIssue(orgId: string, issueId: string): Promise<IssueAttachmentRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('issue_attachments')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('issue_id', '=', issueId)
      .orderBy('created_at', 'asc')
      .execute();
    return rows.map(toAttachment);
  }

  async countsByIssue(orgId: string): Promise<IssueAttachmentCount[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('issue_attachments')
      .select(['issue_id', sql<number | string>`count(*)`.as('count')])
      .where('org_id', '=', orgId)
      .groupBy('issue_id')
      .orderBy('issue_id')
      .execute();
    return rows.map((row) => ({ issueId: row.issue_id, count: Number(row.count) }));
  }

  override async countsByIssues(
    orgId: string,
    issueIds: readonly string[],
  ): Promise<IssueAttachmentCount[]> {
    if (issueIds.length === 0) {
      return [];
    }
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    const counts: IssueAttachmentCount[] = [];
    for (const batch of chunkSqlValues([...new Set(issueIds)])) {
      const rows = await executor
        .selectFrom('issue_attachments')
        .select(['issue_id', sql<number | string>`count(*)`.as('count')])
        .where('org_id', '=', orgId)
        .where('issue_id', 'in', batch)
        .groupBy('issue_id')
        .orderBy('issue_id')
        .execute();
      counts.push(...rows.map((row) => ({ issueId: row.issue_id, count: Number(row.count) })));
    }
    return counts;
  }

  async findById(
    orgId: string,
    issueId: string,
    attachmentId: string,
  ): Promise<IssueAttachmentRecord | undefined> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readExecutor(orgId, session)
      .selectFrom('issue_attachments')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('issue_id', '=', issueId)
      .where('id', '=', attachmentId)
      .executeTakeFirst();
    return row === undefined ? undefined : toAttachment(row);
  }

  async insert(rec: IssueAttachmentRecord): Promise<IssueAttachmentRecord> {
    return await orgTransactions().runInTransaction(
      rec.orgId,
      async () => {
        await this.provider.openOrg(rec.orgId);
        const row = await writeExecutorFor(rec.orgId)
          .insertInto('issue_attachments')
          .values(toRow(rec))
          .returningAll()
          .executeTakeFirst();
        if (row === undefined) {
          throw new Error(`issue attachment ${rec.id} was not stored`);
        }
        return toAttachment(row);
      },
      'issue attachment insert',
    );
  }

  async delete(orgId: string, issueId: string, attachmentId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .deleteFrom('issue_attachments')
          .where('org_id', '=', orgId)
          .where('issue_id', '=', issueId)
          .where('id', '=', attachmentId)
          .execute();
      },
      'issue attachment delete',
    );
  }

  async deleteByIssue(orgId: string, issueId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .deleteFrom('issue_attachments')
          .where('org_id', '=', orgId)
          .where('issue_id', '=', issueId)
          .execute();
      },
      'issue attachment delete by issue',
    );
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}

function toAttachment(row: AttachmentRow): IssueAttachmentRecord {
  return {
    id: row.id,
    orgId: row.org_id,
    issueId: row.issue_id,
    kind: row.kind as IssueAttachmentKind,
    name: row.name,
    mediaType: row.media_type,
    kindMedia: row.kind_media as IssueAttachmentMediaKind,
    sizeBytes: row.size_bytes,
    path: row.path,
    sourceId: row.source_id,
    sourcePath: row.source_path,
    createdAt: row.created_at,
  };
}

function toRow(rec: IssueAttachmentRecord): AttachmentRow {
  return {
    id: rec.id,
    org_id: rec.orgId,
    issue_id: rec.issueId,
    kind: rec.kind,
    name: rec.name,
    media_type: rec.mediaType,
    kind_media: rec.kindMedia,
    size_bytes: rec.sizeBytes,
    path: rec.path,
    source_id: rec.sourceId,
    source_path: rec.sourcePath,
    created_at: rec.createdAt,
  };
}
