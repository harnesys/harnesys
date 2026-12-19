import { Injectable } from '@harnesys/brix';
import {
  type ScriptCommentMode,
  ScriptCommentModeSchema,
  type ScriptPhase,
  ScriptPhaseSchema,
  type ScriptSettledOutcome,
  ScriptSettledOutcomeSchema,
  type TriggerScript,
  TriggerScriptSchema,
} from '@harnesys/contracts';
import type { Kysely, Transaction } from 'kysely';
import {
  type IssueScriptRun,
  type IssueScriptRunInsert,
  type IssueScriptRunSettle,
  isIssueScriptRunStatus,
} from '../../domain/issue/issue-script-run.ts';
import { IssueScriptRunRepositoryPort } from '../../domain/issue/issue-script-run-repository.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { IssueScriptRunsTable, OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type ScriptRunRow = IssueScriptRunsTable;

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

  async interruptRunning(orgId: string, now: string, summary: string): Promise<number> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const result = await writeExecutorFor(orgId)
          .updateTable('issue_script_runs')
          .set({
            status: 'failed',
            outcome: 'failed',
            settled_at: now,
            updated_at: now,
            summary,
          })
          .where('org_id', '=', orgId)
          .where('status', '=', 'running')
          .executeTakeFirst();
        return Number(result.numUpdatedRows ?? 0);
      },
      'issue script run interrupt running',
    );
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }
}

function toInsertRow(rec: IssueScriptRunInsert): ScriptRunRow {
  return {
    id: rec.id,
    org_id: rec.orgId,
    board_id: rec.boardId,
    issue_id: rec.issueId,
    rule_id: rec.ruleId,
    step: rec.step,
    command: rec.command,
    script_json: JSON.stringify(rec.script),
    phase: rec.phase,
    comment: rec.comment,
    verdicts_json: JSON.stringify(rec.verdicts),
    requested_status: rec.requestedStatus,
    status: 'running',
    outcome: null,
    verdict: null,
    exit_code: null,
    duration_ms: null,
    summary: null,
    diagnostics_json: null,
    stdout_tail: null,
    stderr_tail: null,
    cwd: null,
    matched_rule_id: null,
    idempotency_key: rec.idempotencyKey,
    created_at: rec.createdAt,
    started_at: rec.startedAt,
    settled_at: null,
    updated_at: rec.updatedAt,
  };
}

function toScriptRun(row: ScriptRunRow): IssueScriptRun {
  const status = isIssueScriptRunStatus(row.status) ? row.status : 'failed';
  return {
    id: row.id,
    orgId: row.org_id,
    boardId: row.board_id,
    issueId: row.issue_id,
    ruleId: row.rule_id,
    step: row.step,
    command: row.command,
    script: parseScript(row.script_json, row.command),
    phase: parsePhase(row.phase),
    comment: parseComment(row.comment),
    verdicts: parseVerdicts(row.verdicts_json),
    requestedStatus: row.requested_status,
    status,
    outcome: row.outcome === null ? null : parseOutcome(row.outcome),
    verdict: row.verdict,
    exitCode: row.exit_code,
    durationMs: row.duration_ms,
    summary: row.summary,
    diagnostics: parseDiagnostics(row.diagnostics_json),
    stdoutTail: row.stdout_tail,
    stderrTail: row.stderr_tail,
    cwd: row.cwd,
    matchedRuleId: row.matched_rule_id,
    idempotencyKey: row.idempotency_key,
    createdAt: row.created_at,
    startedAt: row.started_at,
    settledAt: row.settled_at,
    updatedAt: row.updated_at,
  };
}

function parseScript(raw: string, command: string): TriggerScript {
  const parsed = TriggerScriptSchema.safeParse(parseJson(raw));
  if (parsed.success) {
    return parsed.data;
  }
  return { command, shell: 'bash', timeoutS: 30 };
}

function parsePhase(raw: string): ScriptPhase {
  const parsed = ScriptPhaseSchema.safeParse(raw);
  return parsed.success ? parsed.data : 'gate';
}

function parseComment(raw: string): ScriptCommentMode {
  const parsed = ScriptCommentModeSchema.safeParse(raw);
  return parsed.success ? parsed.data : 'always';
}

function parseOutcome(raw: string): ScriptSettledOutcome | null {
  const parsed = ScriptSettledOutcomeSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

function parseVerdicts(raw: string): string[] {
  const parsed = parseJson(raw);
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed.filter((entry): entry is string => typeof entry === 'string');
}

function parseDiagnostics(raw: string | null): unknown {
  if (raw === null) {
    return null;
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function serializeDiagnostics(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  try {
    return JSON.stringify(value) ?? null;
  } catch {
    return null;
  }
}
