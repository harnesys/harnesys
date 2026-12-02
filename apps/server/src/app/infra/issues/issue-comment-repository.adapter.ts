import { Injectable } from '@harnesys/brix';
import type { IssueCommentAuthorType } from '@harnesys/contracts';
import { type Kysely, sql, type Transaction } from 'kysely';
import type { IssueCommentInsert, IssueCommentRecord } from '../../domain/issue/issue.ts';
import {
  type IssueCommentCount,
  IssueCommentRepositoryPort,
} from '../../domain/issue/issue-comment-repository.port.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { IssueCommentsTable, OrgDB } from '../persistence/schema/org-db.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type CommentRow = IssueCommentsTable;

@Injectable()
export class IssueCommentRepositoryAdapter extends IssueCommentRepositoryPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async listByIssue(orgId: string, issueId: string): Promise<IssueCommentRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('issue_comments')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('issue_id', '=', issueId)
      .orderBy('created_at', 'asc')
      .execute();
    return rows.map(toComment);
  }

  async countsByIssue(orgId: string): Promise<IssueCommentCount[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('issue_comments')
      .select(['issue_id', sql<number | string>`count(*)`.as('count')])
      .where('org_id', '=', orgId)
      .groupBy('issue_id')
      .orderBy('issue_id')
      .execute();
    return rows.map((row) => ({ issueId: row.issue_id, count: Number(row.count) }));
  }

  async insert(rec: IssueCommentInsert): Promise<IssueCommentRecord> {
    const session = await this.provider.openOrg(rec.orgId);
    const row = await this.writeExecutor(rec.orgId, session)
      .insertInto('issue_comments')
      .values(toRow(rec))
      .returningAll()
      .executeTakeFirst();
    if (row === undefined) {
      throw new Error(`issue comment ${rec.id} was not stored`);
    }
    return toComment(row);
  }

  async deleteByIssue(orgId: string, issueId: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await this.writeExecutor(orgId, session)
      .deleteFrom('issue_comments')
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

function toComment(row: CommentRow): IssueCommentRecord {
  return {
    id: row.id,
    orgId: row.org_id,
    issueId: row.issue_id,
    authorType: row.author_type as IssueCommentAuthorType,
    authorAgentId: row.author_agent_id,
    body: row.body,
    createdAt: row.created_at,
  };
}

function toRow(rec: IssueCommentInsert): CommentRow {
  return {
    id: rec.id,
    org_id: rec.orgId,
    issue_id: rec.issueId,
    author_type: rec.authorType,
    author_agent_id: rec.authorAgentId,
    body: rec.body,
    created_at: rec.createdAt,
  };
}
