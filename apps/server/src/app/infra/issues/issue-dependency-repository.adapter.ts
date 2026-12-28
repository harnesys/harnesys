import { Injectable } from '@harnesys/brix';
import type { IssueDependencyType } from '@harnesys/contracts';
import type { Kysely, Transaction } from 'kysely';
import type { IssueDependencyInsert, IssueDependencyRecord } from '../../domain/issue/issue.ts';
import { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { IssueDependenciesTable, OrgDB } from '../persistence/schema/org-db.ts';
import { chunkSqlValues } from '../persistence/sql-in-chunks.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type DependencyRow = IssueDependenciesTable;

@Injectable()
export class IssueDependencyRepositoryAdapter extends IssueDependencyRepositoryPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async listByIssue(orgId: string, issueId: string): Promise<IssueDependencyRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('issue_dependencies')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('issue_id', '=', issueId)
      .execute();
    return rows.map(toDependency);
  }

  override async listByIssues(
    orgId: string,
    issueIds: readonly string[],
  ): Promise<IssueDependencyRecord[]> {
    if (issueIds.length === 0) {
      return [];
    }
    const session = await this.provider.openOrg(orgId);
    const executor = this.readExecutor(orgId, session);
    const rows: DependencyRow[] = [];
    for (const batch of chunkSqlValues([...new Set(issueIds)])) {
      rows.push(
        ...(await executor
          .selectFrom('issue_dependencies')
          .selectAll()
          .where('org_id', '=', orgId)
          .where('issue_id', 'in', batch)
          .execute()),
      );
    }
    return rows.map(toDependency);
  }

  async listDependents(orgId: string, issueId: string): Promise<IssueDependencyRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('issue_dependencies')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('depends_on_issue_id', '=', issueId)
      .execute();
    return rows.map(toDependency);
  }

  async listAll(orgId: string): Promise<IssueDependencyRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('issue_dependencies')
      .selectAll()
      .where('org_id', '=', orgId)
      .execute();
    return rows.map(toDependency);
  }

  async insert(rec: IssueDependencyInsert): Promise<IssueDependencyRecord> {
    return await orgTransactions().runInTransaction(
      rec.orgId,
      async () => {
        await this.provider.openOrg(rec.orgId);
        const row = await writeExecutorFor(rec.orgId)
          .insertInto('issue_dependencies')
          .values({
            org_id: rec.orgId,
            issue_id: rec.issueId,
            depends_on_issue_id: rec.dependsOnIssueId,
            type: rec.type,
            created_at: rec.createdAt,
          })
          .returningAll()
          .executeTakeFirst();
        if (row === undefined) {
          throw new Error(
            `issue dependency ${rec.issueId} -> ${rec.dependsOnIssueId} was not stored`,
          );
        }
        return toDependency(row);
      },
      'issue dependency insert',
    );
  }

  async delete(orgId: string, issueId: string, dependsOnIssueId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .deleteFrom('issue_dependencies')
          .where('org_id', '=', orgId)
          .where((eb) =>
            eb.or([
              eb.and([
                eb('issue_id', '=', issueId),
                eb('depends_on_issue_id', '=', dependsOnIssueId),
              ]),
              eb.and([
                eb('issue_id', '=', dependsOnIssueId),
                eb('depends_on_issue_id', '=', issueId),
              ]),
            ]),
          )
          .execute();
      },
      'issue dependency delete',
    );
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}

function toDependency(row: DependencyRow): IssueDependencyRecord {
  return {
    orgId: row.org_id,
    issueId: row.issue_id,
    dependsOnIssueId: row.depends_on_issue_id,
    type: row.type as IssueDependencyType,
    createdAt: row.created_at,
  };
}
