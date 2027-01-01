import { issueSearchTokens, postgresIssueTsQuery, sqliteIssueMatchQuery } from 'harnesys';
import { type Kysely, type SqlBool, sql, type Transaction } from 'kysely';
import type { IssueListFilter } from '../../domain/issue/issue-repository.port.ts';
import type { IssuesTable, OrgDB } from '../persistence/schema/org-db.ts';
import { chunkSqlValues } from '../persistence/sql-in-chunks.ts';

export type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
export type OrgDialect = 'sqlite' | 'postgres';

export async function selectIssuesByBoard(
  executor: OrgExecutor,
  orgId: string,
  boardId: string,
): Promise<IssuesTable[]> {
  return await executor
    .selectFrom('issues')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('board_id', '=', boardId)
    .execute();
}

export async function selectIssuesByIds(
  executor: OrgExecutor,
  orgId: string,
  ids: readonly string[],
): Promise<IssuesTable[]> {
  if (ids.length === 0) {
    return [];
  }
  const rows: IssuesTable[] = [];
  for (const batch of chunkSqlValues([...new Set(ids)])) {
    rows.push(
      ...(await executor
        .selectFrom('issues')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('id', 'in', batch)
        .execute()),
    );
  }
  return rows;
}

export async function selectFilteredIssues(
  executor: OrgExecutor,
  orgId: string,
  filter: IssueListFilter,
  dialect: OrgDialect,
): Promise<IssuesTable[]> {
  let query = executor.selectFrom('issues').selectAll().where('org_id', '=', orgId);
  if (filter.includeArchived !== true) {
    query = query.where('archived_at', 'is', null);
  }
  if (filter.boardId !== undefined) {
    query = query.where('board_id', '=', filter.boardId);
  }
  if (filter.statusKey !== undefined) {
    query = query.where('status_key', '=', filter.statusKey);
  }
  if (filter.query !== undefined) {
    const tokens = issueSearchTokens(filter.query);
    if (dialect === 'sqlite') {
      const match = sqliteIssueMatchQuery(tokens);
      if (match !== undefined) {
        query = query.where(
          sql<SqlBool>`issues.rowid IN (SELECT rowid FROM issues_fts WHERE issues_fts MATCH ${match})`,
        );
      }
    } else {
      const tsQuery = postgresIssueTsQuery(tokens);
      if (tsQuery !== undefined) {
        query = query.where(sql<SqlBool>`issues.search_vector @@ to_tsquery('simple', ${tsQuery})`);
      }
    }
  }
  if (filter.assigneeActorId !== undefined) {
    query = query.where('assignee_actor_id', '=', filter.assigneeActorId);
  }
  if (filter.assigneeKind === 'none') {
    query = query.where('assignee_actor_id', 'is', null);
  } else if (filter.assigneeKind !== undefined) {
    const kind = filter.assigneeKind;
    query = query.where((eb) =>
      eb.exists(
        eb
          .selectFrom('actors')
          .select('actors.id')
          .where('actors.org_id', '=', orgId)
          .whereRef('actors.id', '=', 'issues.assignee_actor_id')
          .where('actors.kind', '=', kind),
      ),
    );
  }
  return await query.execute();
}
