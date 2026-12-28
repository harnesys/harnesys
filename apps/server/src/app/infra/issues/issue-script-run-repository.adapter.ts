import { Injectable } from '@harnesys/brix';
import type { Kysely, Transaction } from 'kysely';
import type {
  IssueScriptRun,
  IssueScriptRunInsert,
  IssueScriptRunSettle,
} from '../../domain/issue/issue-script-run.ts';
import { IssueScriptRunRepositoryPort } from '../../domain/issue/issue-script-run-repository.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { serializeDiagnostics, toInsertRow, toScriptRun } from './issue-script-run-mapper.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
const DEFAULT_LIST_LIMIT = 20;

@Injectable()
export class IssueScriptRunRepositoryAdapter extends IssueScriptRunRepositoryPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async insert(rec: IssueScriptRunInsert): Promise<IssueScriptRun> {
    return await orgTransactions().runInTransaction(
      rec.orgId,
      async () => {
        await this.provider.openOrg(rec.orgId);
        const row = await writeExecutorFor(rec.orgId)
          .insertInto('issue_script_runs')
          .values(toInsertRow(rec))
          .returningAll()
          .executeTakeFirst();
        if (row === undefined) {
          throw new Error(`issue script run ${rec.id} was not stored`);
        }
        return toScriptRun(row);
      },
      'issue script run insert',
    );
  }

  async settle(
    orgId: string,
    id: string,
    patch: IssueScriptRunSettle,
  ): Promise<IssueScriptRun | undefined> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const row = await writeExecutorFor(orgId)
          .updateTable('issue_script_runs')
          .set({
            status: patch.outcome,
            outcome: patch.outcome,
            verdict: patch.verdict,
            exit_code: patch.exitCode,
            duration_ms: patch.durationMs,
            summary: patch.summary,
            diagnostics_json: serializeDiagnostics(patch.diagnostics),
            stdout_tail: patch.stdoutTail,
            stderr_tail: patch.stderrTail,
            cwd: patch.cwd,
            settled_at: patch.settledAt,
            updated_at: patch.updatedAt,
          })
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .where('status', '=', 'running')
          .returningAll()
          .executeTakeFirst();
        return row === undefined ? undefined : toScriptRun(row);
      },
      'issue script run settle',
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
          .updateTable('issue_script_runs')
          .set({ matched_rule_id: ruleId, updated_at: updatedAt })
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .execute();
      },
      'issue script run set matched rule',
    );
  }

  async findById(orgId: string, id: string): Promise<IssueScriptRun | undefined> {
    const session = await this.provider.openOrg(orgId);
    const row = await this.readExecutor(orgId, session)
      .selectFrom('issue_script_runs')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .executeTakeFirst();
    return row === undefined ? undefined : toScriptRun(row);
  }

  async listByIssue(
    orgId: string,
    issueId: string,
    limit: number = DEFAULT_LIST_LIMIT,
  ): Promise<IssueScriptRun[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('issue_script_runs')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('issue_id', '=', issueId)
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .limit(Math.max(0, Math.trunc(limit)))
      .execute();
    return rows.map(toScriptRun);
  }

  async listActive(orgId: string, issueId: string): Promise<IssueScriptRun[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('issue_script_runs')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('issue_id', '=', issueId)
      .where('status', '=', 'running')
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .execute();
    return rows.map(toScriptRun);
  }

  async markHandled(orgId: string, id: string, updatedAt: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .updateTable('issue_script_runs')
          .set({ handled_at: updatedAt, updated_at: updatedAt })
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .where('handled_at', 'is', null)
          .execute();
      },
      'issue script run mark handled',
    );
  }

  async listRunning(orgId: string): Promise<IssueScriptRun[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('issue_script_runs')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('status', '=', 'running')
      .orderBy('created_at', 'asc')
      .orderBy('id', 'asc')
      .execute();
    return rows.map(toScriptRun);
  }

  async listUnhandled(orgId: string, limit = DEFAULT_LIST_LIMIT): Promise<IssueScriptRun[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('issue_script_runs')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('status', '!=', 'running')
      .where('handled_at', 'is', null)
      .orderBy('created_at', 'asc')
      .orderBy('id', 'asc')
      .limit(Math.max(0, Math.trunc(limit)))
      .execute();
    return rows.map(toScriptRun);
  }

  async latestGate(
    orgId: string,
    issueId: string,
    since: string,
    statusKey?: string,
    step?: string,
  ): Promise<IssueScriptRun | undefined> {
    const session = await this.provider.openOrg(orgId);
    let query = this.readExecutor(orgId, session)
      .selectFrom('issue_script_runs')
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
    return row === undefined ? undefined : toScriptRun(row);
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}
