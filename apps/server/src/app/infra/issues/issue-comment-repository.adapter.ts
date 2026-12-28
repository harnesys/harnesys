import { Injectable } from '@harnesys/brix';
import type { ActorKind, ActorRef, ActorStatus, IssueCommentAuthorType } from '@harnesys/contracts';
import { type Kysely, sql, type Transaction } from 'kysely';
import type { IssueCommentInsert, IssueCommentRecord } from '../../domain/issue/issue.ts';
import {
  type IssueCommentCount,
  IssueCommentRepositoryPort,
} from '../../domain/issue/issue-comment-repository.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { IssueCommentsTable, OrgDB } from '../persistence/schema/org-db.ts';
import { chunkSqlValues } from '../persistence/sql-in-chunks.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type CommentRow = IssueCommentsTable;

@Injectable()
export class IssueCommentRepositoryAdapter extends IssueCommentRepositoryPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async listByIssue(orgId: string, issueId: string): Promise<IssueCommentRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    const rows = await executor
      .selectFrom('issue_comments')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('issue_id', '=', issueId)
      .orderBy('created_at', 'asc')
      .execute();
    return await this.mapRows(orgId, rows, executor);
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

  override async countsByIssues(
    orgId: string,
    issueIds: readonly string[],
  ): Promise<IssueCommentCount[]> {
    if (issueIds.length === 0) {
      return [];
    }
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    const counts: IssueCommentCount[] = [];
    for (const batch of chunkSqlValues([...new Set(issueIds)])) {
      const rows = await executor
        .selectFrom('issue_comments')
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

  async insert(rec: IssueCommentInsert): Promise<IssueCommentRecord> {
    return await orgTransactions().runInTransaction(
      rec.orgId,
      async () => {
        await this.provider.openOrg(rec.orgId);
        const executor = writeExecutorFor(rec.orgId);
        const row = await executor
          .insertInto('issue_comments')
          .values(toRow(rec))
          .returningAll()
          .executeTakeFirst();
        if (row === undefined) {
          throw new Error(`issue comment ${rec.id} was not stored`);
        }
        const [comment] = await this.mapRows(rec.orgId, [row], executor);
        if (comment === undefined) {
          throw new Error('comment was not read back');
        }
        return comment;
      },
      'issue comment insert',
    );
  }

  async deleteByIssue(orgId: string, issueId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .deleteFrom('issue_comments')
          .where('org_id', '=', orgId)
          .where('issue_id', '=', issueId)
          .execute();
      },
      'issue comment delete by issue',
    );
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  private async mapRows(
    orgId: string,
    rows: readonly CommentRow[],
    executor: OrgExecutor,
  ): Promise<IssueCommentRecord[]> {
    const actorIds = [
      ...new Set(
        rows.flatMap((row) => (row.author_actor_id === null ? [] : [row.author_actor_id])),
      ),
    ];
    const actors = new Map<string, ActorRef>();
    if (actorIds.length > 0) {
      const actorRows = await executor
        .selectFrom('actors')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('id', 'in', actorIds)
        .execute();
      for (const actor of actorRows) {
        actors.set(actor.id, {
          id: actor.id,
          kind: actor.kind as ActorKind,
          displayName: actor.display_name,
          handle: actor.handle,
          avatar: actor.avatar,
          color: actor.color,
          status: actor.status as ActorStatus,
        });
      }
    }
    return rows.map((row) => toComment(row, actors));
  }
}

function toComment(row: CommentRow, actors: ReadonlyMap<string, ActorRef>): IssueCommentRecord {
  return {
    id: row.id,
    orgId: row.org_id,
    issueId: row.issue_id,
    authorType: row.author_type as IssueCommentAuthorType,
    authorAgentId: row.author_agent_id,
    authorActorId: row.author_actor_id,
    author: row.author_actor_id === null ? null : (actors.get(row.author_actor_id) ?? null),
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
    author_actor_id: rec.authorActorId,
  };
}
