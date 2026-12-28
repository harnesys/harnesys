import { Injectable } from '@harnesys/brix';
import type { Kysely, Transaction } from 'kysely';
import {
  ActiveIssueWorkflowStepConflict,
  type IssueWorkflowRun,
  type IssueWorkflowRunInsert,
  type IssueWorkflowRunSettle,
} from '../../domain/issue/issue-workflow-run.ts';
import { IssueWorkflowRunRepositoryPort } from '../../domain/issue/issue-workflow-run-repository.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import {
  encodeResultJson,
  metaFromRow,
  toInsertRow,
  toWorkflowRun,
} from './issue-workflow-run-mapper.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
const DEFAULT_LIST_LIMIT = 20;

@Injectable()
export class IssueWorkflowRunRepositoryAdapter extends IssueWorkflowRunRepositoryPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async insert(rec: IssueWorkflowRunInsert): Promise<IssueWorkflowRun> {
    try {
      return await orgTransactions().runInTransaction(
        rec.orgId,
        async () => {
          await this.provider.openOrg(rec.orgId);
          const row = await writeExecutorFor(rec.orgId)
            .insertInto('issue_workflow_runs')
            .values(toInsertRow(rec))
            .returningAll()
            .executeTakeFirst();
          if (row === undefined) {
            throw new Error(`issue workflow run ${rec.id} was not stored`);
          }
          return toWorkflowRun(row);
        },
        'issue workflow run insert',
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        await this.rethrowDuplicate(rec);
      }
      throw error;
    }
  }

  private async rethrowDuplicate(rec: IssueWorkflowRunInsert): Promise<never> {
    const session = await this.provider.openOrg(rec.orgId).catch(() => null);
    if (session !== null) {
      const executor = this.readExecutor(rec.orgId, session);
      const sameKey = await executor
        .selectFrom('issue_workflow_runs')
        .select('id')
        .where('org_id', '=', rec.orgId)
        .where('idempotency_key', '=', rec.idempotencyKey)
        .executeTakeFirst()
        .catch(() => undefined);
      if (sameKey !== undefined) {
        throw new Error(
          `issue workflow run with idempotency key ${rec.idempotencyKey} already exists`,
        );
      }
      const active = await executor
        .selectFrom('issue_workflow_runs')
        .select('id')
        .where('org_id', '=', rec.orgId)
        .where('issue_id', '=', rec.issueId)
        .where('step', '=', rec.step)
        .where('status', '=', 'running')
        .executeTakeFirst()
        .catch(() => undefined);
      if (active !== undefined) {
        throw new ActiveIssueWorkflowStepConflict(rec.orgId, rec.issueId, rec.step);
      }
    }
    throw new Error(`issue workflow run ${rec.id} conflicts with an existing row`);
  }

  async settle(
    orgId: string,
    id: string,
    patch: IssueWorkflowRunSettle,
  ): Promise<IssueWorkflowRun | undefined> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const existing = await executor
          .selectFrom('issue_workflow_runs')
          .selectAll()
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .where('status', '=', 'running')
          .executeTakeFirst();
        if (existing === undefined) {
          return undefined;
        }
        const row = await executor
          .updateTable('issue_workflow_runs')
          .set({
            status: patch.outcome,
            outcome: patch.outcome,
            verdict: patch.verdict,
            result_json: encodeResultJson(patch.result, metaFromRow(existing)),
            error: patch.error,
            updated_at: patch.updatedAt,
          })
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .where('status', '=', 'running')
          .returningAll()
          .executeTakeFirst();
        return row === undefined ? undefined : toWorkflowRun(row);
      },
      'issue workflow run settle',
    );
  }

  async setMatchedRule(
    orgId: string,
    id: string,
    ruleId: string | null,
    updatedAt: string,
  ): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .updateTable('issue_workflow_runs')
          .set({ matched_rule_id: ruleId, updated_at: updatedAt })
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .execute();
      },
      'issue workflow run set matched rule',
    );
  }

  async markHandled(orgId: string, id: string, updatedAt: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .updateTable('issue_workflow_runs')
          .set({ handled_at: updatedAt, updated_at: updatedAt })
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .where('handled_at', 'is', null)
          .execute();
      },
      'issue workflow run mark handled',
    );
  }

  async findById(orgId: string, id: string): Promise<IssueWorkflowRun | undefined> {
    const row = await this.readOne(orgId, (executor) =>
      executor
        .selectFrom('issue_workflow_runs')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('id', '=', id)
        .executeTakeFirst(),
    );
    return row === undefined ? undefined : toWorkflowRun(row);
  }

  async findByRunId(orgId: string, runId: string): Promise<IssueWorkflowRun | undefined> {
    const row = await this.readOne(orgId, (executor) =>
      executor
        .selectFrom('issue_workflow_runs')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('run_id', '=', runId)
        .executeTakeFirst(),
    );
    return row === undefined ? undefined : toWorkflowRun(row);
  }

  async findByIdempotencyKey(
    orgId: string,
    idempotencyKey: string,
  ): Promise<IssueWorkflowRun | undefined> {
    const row = await this.readOne(orgId, (executor) =>
      executor
        .selectFrom('issue_workflow_runs')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('idempotency_key', '=', idempotencyKey)
        .executeTakeFirst(),
    );
    return row === undefined ? undefined : toWorkflowRun(row);
  }

  async listByIssue(
    orgId: string,
    issueId: string,
    limit: number = DEFAULT_LIST_LIMIT,
  ): Promise<IssueWorkflowRun[]> {
    return await this.readMany(
      orgId,
      async (executor) =>
        await executor
          .selectFrom('issue_workflow_runs')
          .selectAll()
          .where('org_id', '=', orgId)
          .where('issue_id', '=', issueId)
          .orderBy('created_at', 'desc')
          .orderBy('id', 'desc')
          .limit(Math.max(0, Math.trunc(limit)))
          .execute(),
    );
  }

  async listActive(orgId: string, issueId: string): Promise<IssueWorkflowRun[]> {
    return await this.readMany(
      orgId,
      async (executor) =>
        await executor
          .selectFrom('issue_workflow_runs')
          .selectAll()
          .where('org_id', '=', orgId)
          .where('issue_id', '=', issueId)
          .where('status', '=', 'running')
          .orderBy('created_at', 'desc')
          .orderBy('id', 'desc')
          .execute(),
    );
  }

  async listRunning(orgId: string): Promise<IssueWorkflowRun[]> {
    return await this.readMany(
      orgId,
      async (executor) =>
        await executor
          .selectFrom('issue_workflow_runs')
          .selectAll()
          .where('org_id', '=', orgId)
          .where('status', '=', 'running')
          .orderBy('created_at', 'asc')
          .orderBy('id', 'asc')
          .execute(),
    );
  }

  async listUnhandled(orgId: string, limit = DEFAULT_LIST_LIMIT): Promise<IssueWorkflowRun[]> {
    return await this.readMany(
      orgId,
      async (executor) =>
        await executor
          .selectFrom('issue_workflow_runs')
          .selectAll()
          .where('org_id', '=', orgId)
          .where('status', '!=', 'running')
          .where('handled_at', 'is', null)
          .orderBy('created_at', 'asc')
          .orderBy('id', 'asc')
          .limit(Math.max(0, Math.trunc(limit)))
          .execute(),
    );
  }

  async latestGate(
    orgId: string,
    issueId: string,
    since: string,
    statusKey?: string,
    step?: string,
  ): Promise<IssueWorkflowRun | undefined> {
    const session = await this.provider.openOrg(orgId);
    let query = this.readExecutor(orgId, session)
      .selectFrom('issue_workflow_runs')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('issue_id', '=', issueId)
      .where('phase', '=', 'gate')
      .where('created_at', '>=', since);
    if (statusKey !== undefined) {
      query = query.where('requested_status', '=', statusKey);
    }
    if (step !== undefined) {
      query = query.where('step', '=', step);
    }
    const row = await query
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .limit(1)
      .executeTakeFirst();
    return row === undefined ? undefined : toWorkflowRun(row);
  }

  private async readOne<T>(
    orgId: string,
    query: (executor: OrgExecutor) => Promise<T | undefined>,
  ): Promise<T | undefined> {
    const session = await this.provider.openOrg(orgId);
    return await query(this.readExecutor(orgId, session));
  }

  private async readMany(
    orgId: string,
    query: (executor: OrgExecutor) => Promise<Array<Parameters<typeof toWorkflowRun>[0]>>,
  ): Promise<IssueWorkflowRun[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await query(this.readExecutor(orgId, session));
    return rows.map(toWorkflowRun);
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}
