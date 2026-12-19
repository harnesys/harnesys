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
import {
  type IssueScriptRun,
  type IssueScriptRunInsert,
  isIssueScriptRunStatus,
} from '../../domain/issue/issue-script-run.ts';
import type { IssueScriptRunsTable } from '../persistence/schema/org-db.ts';

type ScriptRunRow = IssueScriptRunsTable;

export function toInsertRow(rec: IssueScriptRunInsert): ScriptRunRow {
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
    handled_at: null,
    idempotency_key: rec.idempotencyKey,
    created_at: rec.createdAt,
    started_at: rec.startedAt,
    settled_at: null,
    updated_at: rec.updatedAt,
  };
}

export function toScriptRun(row: ScriptRunRow): IssueScriptRun {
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
    handledAt: row.handled_at ?? null,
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

export function serializeDiagnostics(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  try {
    return JSON.stringify(value) ?? null;
  } catch {
    return null;
  }
}
