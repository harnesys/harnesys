import { Injectable } from '@harnesys/brix';
import type { Kysely, Transaction } from 'kysely';
import {
  IssueExecutionPort,
  type ReserveIssueExecutionInput,
} from '../../domain/issue/issue-execution.port.ts';
import type { IssueExecution, IssueExecutionState } from '../../domain/issue/issue-execution.ts';
import { ISSUE_EXECUTION_ACTIVE_STATES } from '../../domain/issue/issue-execution.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { IssueExecutionsTable, OrgDB } from '../persistence/schema/org-db.ts';
import { writeExecutorFor } from './org-executor.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type ExecutionRow = IssueExecutionsTable;

const ACTIVE_STATES = [...ISSUE_EXECUTION_ACTIVE_STATES];

@Injectable()
export class IssueExecutionAdapter extends IssueExecutionPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async findById(orgId: string, id: string): Promise<IssueExecution | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readExecutor(orgId, session)
      .selectFrom('issue_executions')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .executeTakeFirst();
    return row === undefined ? null : mapRow(row);
  }

  async findActiveByIssue(orgId: string, issueId: string): Promise<IssueExecution | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readExecutor(orgId, session)
      .selectFrom('issue_executions')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('issue_id', '=', issueId)
      .where('state', 'in', ACTIVE_STATES)
      .executeTakeFirst();
    return row === undefined ? null : mapRow(row);
  }

  async findByCorrelationId(orgId: string, correlationId: string): Promise<IssueExecution | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readExecutor(orgId, session)
      .selectFrom('issue_executions')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('correlation_id', '=', correlationId)
      .executeTakeFirst();
    return row === undefined ? null : mapRow(row);
  }

  async findByRunId(orgId: string, runId: string): Promise<IssueExecution | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readExecutor(orgId, session)
      .selectFrom('issue_executions')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('run_id', '=', runId)
      .executeTakeFirst();
    return row === undefined ? null : mapRow(row);
  }

  async findLatestByIssue(orgId: string, issueId: string): Promise<IssueExecution | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readExecutor(orgId, session)
      .selectFrom('issue_executions')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('issue_id', '=', issueId)
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .executeTakeFirst();
    return row === undefined ? null : mapRow(row);
  }

  async listActive(orgId: string): Promise<IssueExecution[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('issue_executions')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('state', 'in', ACTIVE_STATES)
      .execute();
    return rows.map(mapRow);
  }

  async reserve(input: ReserveIssueExecutionInput): Promise<IssueExecution> {
    return await orgTransactions().runInTransaction(
      input.orgId,
      async () => {
        await this.provider.openOrg(input.orgId);
        const executor = writeExecutorFor(input.orgId);
        const inserted = await executor
          .insertInto('issue_executions')
          .values({
            id: input.id,
            org_id: input.orgId,
            issue_id: input.issueId,
            run_id: null,
            agent_id: input.agentId,
            worktree_id: input.worktreeId ?? null,
            correlation_id: input.correlationId,
            lease_epoch: 1,
            state: 'reserved',
            requested_status: input.requestedStatus,
            rule_id: input.ruleId ?? null,
            profile_id: input.profileId ?? null,
            created_at: input.createdAt,
            updated_at: input.updatedAt,
          })
          .onConflict((conflict) => conflict.doNothing())
          .returningAll()
          .executeTakeFirst();
        if (inserted !== undefined) {
          return mapRow(inserted);
        }
        const recovered = await findActiveReservation(
          executor,
          input.orgId,
          input.issueId,
          input.correlationId,
        );
        if (recovered !== null) {
          return recovered;
        }
        throw new Error('issue execution reserve conflicted without an active execution');
      },
      'issue execution reserve',
    );
  }

  async setWorktree(
    orgId: string,
    id: string,
    worktreeId: string,
    updatedAt: string,
  ): Promise<IssueExecution | null> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const row = await writeExecutorFor(orgId)
          .updateTable('issue_executions')
          .set({ worktree_id: worktreeId, updated_at: updatedAt })
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .where('state', 'in', ACTIVE_STATES)
          .returningAll()
          .executeTakeFirst();
        return row === undefined ? null : mapRow(row);
      },
      'issue execution set worktree',
    );
  }

  async activate(
    orgId: string,
    id: string,
    runId: string,
    updatedAt: string,
  ): Promise<IssueExecution | null> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const row = await writeExecutorFor(orgId)
          .updateTable('issue_executions')
          .set({ run_id: runId, state: 'active', updated_at: updatedAt })
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .where('state', '=', 'reserved')
          .returningAll()
          .executeTakeFirst();
        return row === undefined ? null : mapRow(row);
      },
      'issue execution activate',
    );
  }

  async setState(
    orgId: string,
    id: string,
    state: IssueExecutionState,
    updatedAt: string,
  ): Promise<IssueExecution | null> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const row = await writeExecutorFor(orgId)
          .updateTable('issue_executions')
          .set({ state, updated_at: updatedAt })
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .where('state', '!=', 'released')
          .returningAll()
          .executeTakeFirst();
        return row === undefined ? null : mapRow(row);
      },
      'issue execution set state',
    );
  }

  async setVerdict(
    orgId: string,
    id: string,
    verdict: string,
    updatedAt: string,
  ): Promise<IssueExecution | null> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const row = await writeExecutorFor(orgId)
          .updateTable('issue_executions')
          .set({ verdict, updated_at: updatedAt })
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .where('state', '!=', 'released')
          .where('outcome', 'is', null)
          .returningAll()
          .executeTakeFirst();
        return row === undefined ? null : mapRow(row);
      },
      'issue execution set verdict',
    );
  }

  async release(orgId: string, id: string, updatedAt: string): Promise<IssueExecution | null> {
    return this.setState(orgId, id, 'released', updatedAt);
  }

  async releaseByRunId(
    orgId: string,
    runId: string,
    updatedAt: string,
  ): Promise<IssueExecution | null> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const existing = await executor
          .selectFrom('issue_executions')
          .selectAll()
          .where('org_id', '=', orgId)
          .where('run_id', '=', runId)
          .executeTakeFirst();
        if (existing === undefined || existing.state === 'released') {
          return null;
        }
        const row = await executor
          .updateTable('issue_executions')
          .set({ state: 'released', updated_at: updatedAt })
          .where('org_id', '=', orgId)
          .where('id', '=', existing.id)
          .where('state', '!=', 'released')
          .returningAll()
          .executeTakeFirst();
        return row === undefined ? null : mapRow(row);
      },
      'issue execution release by run',
    );
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}

async function findActiveReservation(
  executor: OrgExecutor,
  orgId: string,
  issueId: string,
  correlationId: string,
): Promise<IssueExecution | null> {
  const byCorrelation = await executor
    .selectFrom('issue_executions')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('correlation_id', '=', correlationId)
    .where('state', 'in', ACTIVE_STATES)
    .executeTakeFirst();
  if (byCorrelation !== undefined) {
    return mapRow(byCorrelation);
  }
  const byIssue = await executor
    .selectFrom('issue_executions')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('issue_id', '=', issueId)
    .where('state', 'in', ACTIVE_STATES)
    .executeTakeFirst();
  return byIssue === undefined ? null : mapRow(byIssue);
}

function mapRow(row: ExecutionRow): IssueExecution {
  return {
    id: row.id,
    orgId: row.org_id,
    issueId: row.issue_id,
    runId: row.run_id,
    agentId: row.agent_id,
    worktreeId: row.worktree_id,
    correlationId: row.correlation_id,
    leaseEpoch: row.lease_epoch,
    state: row.state as IssueExecutionState,
    requestedStatus: row.requested_status,
    ruleId: row.rule_id,
    profileId: row.profile_id,
    verdict: row.verdict,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
