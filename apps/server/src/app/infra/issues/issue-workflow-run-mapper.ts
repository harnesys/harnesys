import {
  type ScriptCommentMode,
  ScriptCommentModeSchema,
  type ScriptPhase,
  ScriptPhaseSchema,
  type WorkflowOutcome,
  WorkflowSettledOutcomeSchema,
} from '@harnesys/contracts';
import {
  type IssueWorkflowRun,
  type IssueWorkflowRunInsert,
  isIssueWorkflowRunStatus,
} from '../../domain/issue/issue-workflow-run.ts';
import type { IssueWorkflowRunsTable } from '../persistence/schema/org-db.ts';

type WorkflowRunRow = IssueWorkflowRunsTable;

const META_KEY = '__harnesysIssueWorkflowRun';

interface StoredWorkflowMeta {
  comment: ScriptCommentMode;
  verdicts: string[];
  workflowVersion: number | null;
  workflowName: string | null;
}

interface ParsedResult {
  result: unknown;
  meta: Partial<StoredWorkflowMeta> | null;
}

export function toInsertRow(rec: IssueWorkflowRunInsert): WorkflowRunRow {
  const meta: StoredWorkflowMeta = {
    comment: rec.comment ?? 'always',
    verdicts: [...(rec.verdicts ?? [])],
    workflowVersion: rec.workflowVersion,
    workflowName: rec.workflowName,
  };
  return {
    id: rec.id,
    org_id: rec.orgId,
    board_id: rec.boardId,
    issue_id: rec.issueId,
    rule_id: rec.ruleId,
    step: rec.step,
    workflow_id: rec.workflowId,
    workflow_version_id: rec.workflowVersionId,
    run_id: rec.runId,
    phase: rec.phase,
    requested_status: rec.requestedStatus,
    status: 'running',
    outcome: null,
    verdict: null,
    result_json: encodeResultJson(null, meta),
    error: null,
    matched_rule_id: null,
    handled_at: null,
    idempotency_key: rec.idempotencyKey,
    created_at: rec.createdAt,
    updated_at: rec.updatedAt,
  };
}

export function toWorkflowRun(row: WorkflowRunRow): IssueWorkflowRun {
  const parsed = parseResultJson(row.result_json);
  const status = isIssueWorkflowRunStatus(row.status) ? row.status : 'failed';
  return {
    id: row.id,
    orgId: row.org_id,
    boardId: row.board_id,
    issueId: row.issue_id,
    ruleId: row.rule_id,
    step: row.step,
    phase: parsePhase(row.phase),
    workflowId: row.workflow_id,
    workflowVersionId: row.workflow_version_id,
    workflowVersion: parsed.meta?.workflowVersion ?? null,
    workflowName: parsed.meta?.workflowName ?? null,
    runId: row.run_id,
    requestedStatus: row.requested_status,
    status,
    outcome: row.outcome === null ? null : parseOutcome(row.outcome),
    verdict: row.verdict,
    result: parsed.result,
    error: row.error,
    matchedRuleId: row.matched_rule_id,
    handledAt: row.handled_at ?? null,
    idempotencyKey: row.idempotency_key,
    comment: parseComment(parsed.meta?.comment),
    verdicts: parsed.meta?.verdicts === undefined ? [] : [...parsed.meta.verdicts],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Encodes the settled result together with fields that have no dedicated column
 * (`comment`, declared `verdicts`, workflow version/name snapshot) in `result_json`.
 * The decoded public `result` stays the raw workflow result.
 */
export function encodeResultJson(result: unknown, meta: StoredWorkflowMeta): string | null {
  const hasMeta =
    meta.comment !== 'always' ||
    meta.verdicts.length > 0 ||
    meta.workflowVersion !== null ||
    meta.workflowName !== null;
  if (!hasMeta) {
    return serializeResult(result);
  }
  try {
    return JSON.stringify({ [META_KEY]: meta, result: result === undefined ? null : result });
  } catch {
    return null;
  }
}

export function metaFromRow(row: WorkflowRunRow): StoredWorkflowMeta {
  const parsed = parseResultJson(row.result_json);
  return {
    comment: parseComment(parsed.meta?.comment),
    verdicts: parsed.meta?.verdicts === undefined ? [] : [...parsed.meta.verdicts],
    workflowVersion: parsed.meta?.workflowVersion ?? null,
    workflowName: parsed.meta?.workflowName ?? null,
  };
}

function parseResultJson(raw: string | null): ParsedResult {
  if (raw === null) {
    return { result: null, meta: null };
  }
  let value: unknown;
  try {
    value = JSON.parse(raw) as unknown;
  } catch {
    return { result: null, meta: null };
  }
  if (typeof value === 'object' && value !== null && !Array.isArray(value) && META_KEY in value) {
    const envelope = value as Record<string, unknown>;
    const metaRaw = envelope[META_KEY];
    return {
      result: envelope.result === undefined ? null : envelope.result,
      meta: parseMeta(metaRaw),
    };
  }
  return { result: value, meta: null };
}

function parseMeta(raw: unknown): Partial<StoredWorkflowMeta> | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  return {
    ...(typeof record.comment === 'string' ? { comment: parseComment(record.comment) } : {}),
    ...(Array.isArray(record.verdicts)
      ? {
          verdicts: record.verdicts.filter(
            (entry): entry is string => typeof entry === 'string',
          ),
        }
      : {}),
    ...(typeof record.workflowVersion === 'number' && Number.isInteger(record.workflowVersion)
      ? { workflowVersion: record.workflowVersion }
      : record.workflowVersion === null
        ? { workflowVersion: null }
        : {}),
    ...(typeof record.workflowName === 'string'
      ? { workflowName: record.workflowName }
      : record.workflowName === null
        ? { workflowName: null }
        : {}),
  };
}

function serializeResult(result: unknown): string | null {
  if (result === null || result === undefined) {
    return null;
  }
  try {
    return JSON.stringify(result) ?? null;
  } catch {
    return null;
  }
}

function parsePhase(raw: string): ScriptPhase {
  const parsed = ScriptPhaseSchema.safeParse(raw);
  return parsed.success ? parsed.data : 'gate';
}

function parseComment(raw: string | undefined): ScriptCommentMode {
  const parsed = ScriptCommentModeSchema.safeParse(raw);
  return parsed.success ? parsed.data : 'always';
}

function parseOutcome(raw: string): WorkflowOutcome | null {
  const parsed = WorkflowSettledOutcomeSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
