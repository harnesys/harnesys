import { Injectable } from '@harnesys/brix';
import type { IssueAttachmentKind } from '@harnesys/contracts';
import { type Kysely, sql, type Transaction } from 'kysely';
import type { IssueAttachmentMediaKind, IssueAttachmentRecord } from '../../domain/issue/issue.ts';
import {
  type IssueAttachmentCount,
  IssueAttachmentRepositoryPort,
} from '../../domain/issue/issue-attachment-repository.port.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { IssueAttachmentsTable, OrgDB } from '../persistence/schema/org-db.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';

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
    const session = await this.provider.openOrg(rec.orgId);
    const row = await this.writeExecutor(rec.orgId, session)
      .insertInto('issue_attachments')
      .values(toRow(rec))
      .returningAll()
      .executeTakeFirst();
    if (row === undefined) {
      throw new Error(`issue attachment ${rec.id} was not stored`);
    }
    return toAttachment(row);
  }

  async delete(orgId: string, issueId: string, attachmentId: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await this.writeExecutor(orgId, session)
      .deleteFrom('issue_attachments')
      .where('org_id', '=', orgId)
      .where('issue_id', '=', issueId)
      .where('id', '=', attachmentId)
      .execute();
  }

  async deleteByIssue(orgId: string, issueId: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await this.writeExecutor(orgId, session)
      .deleteFrom('issue_attachments')
      .where('org_id', '=', orgId)
      .where('issue_id', '=', issueId)
      .execute();
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  private writeExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return transactionExecutorOf(orgId) ?? session.kysely;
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
