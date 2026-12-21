import type {
  WorkflowAttemptStatus,
  WorkflowRunError,
  WorkflowStallReason,
} from '@harnesys/contracts';
import type { Selectable, Updateable } from 'kysely';
import type {
  WorkflowAttemptPatch,
  WorkflowAttemptRecord,
} from '../../../../domain/workflow/run/workflow-run.ts';
import type { WorkflowStepAttemptsTable } from '../../../persistence/schema/org-db.workflows.ts';
import { parseJsonColumn } from './workflow-sql.mapping.ts';

export type WorkflowStepAttemptRow = Selectable<WorkflowStepAttemptsTable>;

function encodeNullableJson(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  const text = JSON.stringify(value);
  return text === undefined ? 'null' : text;
}

export function attemptFromRow(row: WorkflowStepAttemptRow): WorkflowAttemptRecord {
  return {
    id: row.id,
    stepId: row.step_id,
    attempt: row.attempt,
    status: row.status as WorkflowAttemptStatus,
    error:
      row.error_json === null ? null : (parseJsonColumn(row.error_json) as WorkflowRunError | null),
    stallReason: row.stall_reason as WorkflowStallReason | null,
    childRunId: row.child_run_id,
    childThreadId: row.child_thread_id,
    childWorkflowRunId: row.child_workflow_run_id,
    scriptRunId: row.script_run_id,
    humanTaskId: row.human_task_id,
    idempotencyKey: row.idempotency_key,
    costUsd: Number(row.cost_usd ?? 0),
    tokens: Number(row.tokens ?? 0),
    cacheReadTokens: Number(row.cache_read_tokens ?? 0),
    cacheWriteTokens: Number(row.cache_write_tokens ?? 0),
    startedAt: row.started_at,
    settledAt: row.settled_at,
    durationMs: row.duration_ms,
  };
}

export function attemptInsertValues(
  record: WorkflowAttemptRecord,
  orgId: string,
): Omit<
  WorkflowStepAttemptRow,
  'cost_usd' | 'tokens' | 'cache_read_tokens' | 'cache_write_tokens'
> & {
  cost_usd: number;
  tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
} {
  return {
    id: record.id,
    org_id: orgId,
    step_id: record.stepId,
    attempt: record.attempt,
    status: record.status,
    error_json: encodeNullableJson(record.error),
    stall_reason: record.stallReason ?? null,
    child_run_id: record.childRunId ?? null,
    child_thread_id: record.childThreadId ?? null,
    child_workflow_run_id: record.childWorkflowRunId ?? null,
    script_run_id: record.scriptRunId ?? null,
    human_task_id: record.humanTaskId ?? null,
    idempotency_key: record.idempotencyKey ?? null,
    cost_usd: record.costUsd,
    tokens: record.tokens,
    cache_read_tokens: record.cacheReadTokens,
    cache_write_tokens: record.cacheWriteTokens,
    started_at: record.startedAt,
    settled_at: record.settledAt,
    duration_ms: record.durationMs ?? null,
  };
}

function applyAttemptReferencePatch(
  patch: WorkflowAttemptPatch,
  values: Updateable<WorkflowStepAttemptsTable>,
): void {
  if ('stallReason' in patch) {
    values.stall_reason = patch.stallReason ?? null;
  }
  if ('childRunId' in patch) {
    values.child_run_id = patch.childRunId ?? null;
  }
  if ('childThreadId' in patch) {
    values.child_thread_id = patch.childThreadId ?? null;
  }
  if ('childWorkflowRunId' in patch) {
    values.child_workflow_run_id = patch.childWorkflowRunId ?? null;
  }
  if ('scriptRunId' in patch) {
    values.script_run_id = patch.scriptRunId ?? null;
  }
  if ('humanTaskId' in patch) {
    values.human_task_id = patch.humanTaskId ?? null;
  }
  if ('idempotencyKey' in patch) {
    values.idempotency_key = patch.idempotencyKey ?? null;
  }
}

function applyAttemptOutcomePatch(
  patch: WorkflowAttemptPatch,
  values: Updateable<WorkflowStepAttemptsTable>,
): void {
  if ('status' in patch && patch.status !== undefined) {
    values.status = patch.status;
  }
  if ('error' in patch) {
    values.error_json = encodeNullableJson(patch.error);
  }
  if ('costUsd' in patch && patch.costUsd !== undefined) {
    values.cost_usd = patch.costUsd;
  }
  if ('tokens' in patch && patch.tokens !== undefined) {
    values.tokens = patch.tokens;
  }
  if ('cacheReadTokens' in patch && patch.cacheReadTokens !== undefined) {
    values.cache_read_tokens = patch.cacheReadTokens;
  }
  if ('cacheWriteTokens' in patch && patch.cacheWriteTokens !== undefined) {
    values.cache_write_tokens = patch.cacheWriteTokens;
  }
  if ('settledAt' in patch) {
    values.settled_at = patch.settledAt ?? null;
  }
  if ('durationMs' in patch) {
    values.duration_ms = patch.durationMs ?? null;
  }
}

export function attemptPatchValues(
  patch: WorkflowAttemptPatch,
): Updateable<WorkflowStepAttemptsTable> {
  const values: Updateable<WorkflowStepAttemptsTable> = {};
  applyAttemptReferencePatch(patch, values);
  applyAttemptOutcomePatch(patch, values);
  return values;
}
