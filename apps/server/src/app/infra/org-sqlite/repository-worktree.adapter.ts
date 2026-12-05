import { Injectable } from '@harnesys/brix';
import { type Kysely, type Transaction } from 'kysely';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import {
  RepositoryWorktreePort,
  type UpsertRepositoryWorktreeInput,
} from '../../domain/source/repository-worktree.port.ts';
import type {
  RepositoryWorktree,
  RepositoryWorktreeState,
} from '../../domain/source/repository-worktree.ts';
import { isActiveWorktreeState } from '../../domain/source/repository-worktree.ts';
import { WorktreeBranchInUseException } from '../../domain/source/source.error.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import { conflictColumns } from '../persistence/org-sql.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { writeExecutorFor } from './org-executor.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

const ACTIVE_STATES: RepositoryWorktreeState[] = ['creating', 'ready', 'removing'];

@Injectable()
export class RepositoryWorktreeAdapter extends RepositoryWorktreePort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async findById(orgId: string, worktreeId: string): Promise<RepositoryWorktree | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.reader(orgId, session)
      .selectFrom('repository_worktrees')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', worktreeId)
      .executeTakeFirst();
    return row ? mapRow(row) : null;
  }

  async findByOperationId(orgId: string, operationId: string): Promise<RepositoryWorktree | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.reader(orgId, session)
      .selectFrom('repository_worktrees')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('operation_id', '=', operationId)
      .executeTakeFirst();
    return row ? mapRow(row) : null;
  }

  async findActiveByBranch(
    orgId: string,
    sourceId: string,
    hostId: string,
    branch: string,
  ): Promise<RepositoryWorktree | null> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('repository_worktrees')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('source_id', '=', sourceId)
      .where('host_id', '=', hostId)
      .where('branch', '=', branch)
      .where('state', 'in', ACTIVE_STATES)
      .execute();
    const active = rows.find((row) => isActiveWorktreeState(row.state as RepositoryWorktreeState));
    return active ? mapRow(active) : null;
  }

  async listCreating(orgId: string): Promise<RepositoryWorktree[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('repository_worktrees')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('state', '=', 'creating')
      .execute();
    return rows.map(mapRow);
  }

  async listForSource(orgId: string, sourceId: string): Promise<RepositoryWorktree[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('repository_worktrees')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('source_id', '=', sourceId)
      .where('state', '!=', 'failed')
      .execute();
    return rows.map(mapRow);
  }

  async listForHost(
    orgId: string,
    sourceId: string,
    hostId: string,
  ): Promise<RepositoryWorktree[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('repository_worktrees')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('source_id', '=', sourceId)
      .where('host_id', '=', hostId)
      .execute();
    return rows.map(mapRow);
  }

  async listForIssue(orgId: string, issueId: string): Promise<RepositoryWorktree[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.reader(orgId, session)
      .selectFrom('repository_worktrees')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('issue_id', '=', issueId)
      .where('state', '!=', 'failed')
      .execute();
    return rows.map(mapRow);
  }

  async upsert(input: UpsertRepositoryWorktreeInput): Promise<RepositoryWorktree> {
    return await orgTransactions().runInTransaction(
      input.orgId,
      async () => {
        const session = await this.provider.openOrg(input.orgId);
        const values = {
          id: input.id,
          org_id: input.orgId,
          source_id: input.sourceId,
          host_id: input.hostId,
          branch: input.branch,
          base_commit: input.baseCommit ?? null,
          state: input.state,
          active_run_id: input.activeRunId ?? null,
          operation_id: input.operationId,
          issue_id: input.issueId ?? null,
          last_error_code: input.lastErrorCode ?? null,
          created_at: input.createdAt,
          updated_at: input.updatedAt,
        };
        try {
          const row = await writeExecutorFor(input.orgId)
            .insertInto('repository_worktrees')
            .values(values)
            .onConflict((conflict) =>
              conflict.columns(conflictColumns(session, ['id'] as const)).doUpdateSet({
                source_id: values.source_id,
                host_id: values.host_id,
                branch: values.branch,
                base_commit: values.base_commit,
                state: values.state,
                active_run_id: values.active_run_id,
                operation_id: values.operation_id,
                issue_id: values.issue_id,
                last_error_code: values.last_error_code,
                updated_at: values.updated_at,
              }),
            )
            .returningAll()
            .executeTakeFirst();
          if (row === undefined) {
            return mapRow(values);
          }
          return mapRow(row);
        } catch (error) {
          if (!isUniqueViolation(error)) {
            throw error;
          }
          const occupied = await this.findActiveByBranch(
            input.orgId,
            input.sourceId,
            input.hostId,
            input.branch,
          );
          if (occupied) {
            throw new WorktreeBranchInUseException(input.branch, occupied.id);
          }
          throw error;
        }
      },
      'worktree upsert',
    );
  }

  async setState(
    orgId: string,
    worktreeId: string,
    patch: {
      state: RepositoryWorktreeState;
      baseCommit?: string | null;
      lastErrorCode?: string | null;
      updatedAt: string;
    },
  ): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .updateTable('repository_worktrees')
          .set({
            state: patch.state,
            ...(patch.baseCommit !== undefined ? { base_commit: patch.baseCommit } : {}),
            ...(patch.lastErrorCode !== undefined ? { last_error_code: patch.lastErrorCode } : {}),
            updated_at: patch.updatedAt,
          })
          .where('org_id', '=', orgId)
          .where('id', '=', worktreeId)
          .execute();
      },
      'worktree set state',
    );
  }

  async setActiveRunId(
    orgId: string,
    worktreeId: string,
    activeRunId: string | null,
    updatedAt: string,
  ): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .updateTable('repository_worktrees')
          .set({ active_run_id: activeRunId, updated_at: updatedAt })
          .where('org_id', '=', orgId)
          .where('id', '=', worktreeId)
          .execute();
      },
      'worktree set active run',
    );
  }

  async clearActiveRun(orgId: string, runId: string, updatedAt: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .updateTable('repository_worktrees')
          .set({ active_run_id: null, updated_at: updatedAt })
          .where('org_id', '=', orgId)
          .where('active_run_id', '=', runId)
          .execute();
      },
      'worktree clear active run',
    );
  }

  async remove(orgId: string, worktreeId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .deleteFrom('repository_worktrees')
          .where('org_id', '=', orgId)
          .where('id', '=', worktreeId)
          .execute();
      },
      'worktree remove',
    );
  }

  private reader(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}

function mapRow(row: {
  id: string;
  org_id: string;
  source_id: string;
  host_id: string;
  branch: string;
  base_commit: string | null;
  state: string;
  active_run_id: string | null;
  operation_id: string;
  issue_id: string | null;
  last_error_code: string | null;
  created_at: string;
  updated_at: string;
}): RepositoryWorktree {
  return {
    id: row.id,
    orgId: row.org_id,
    sourceId: row.source_id,
    hostId: row.host_id,
    branch: row.branch,
    baseCommit: row.base_commit,
    state: row.state as RepositoryWorktreeState,
    activeRunId: row.active_run_id,
    operationId: row.operation_id,
    issueId: row.issue_id,
    lastErrorCode: row.last_error_code,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
