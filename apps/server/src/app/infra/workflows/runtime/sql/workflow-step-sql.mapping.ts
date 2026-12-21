import type { WorkflowNodeType, WorkflowRunError, WorkflowStepStatus } from '@harnesys/contracts';
import type { Selectable, Updateable } from 'kysely';
import type {
  WorkflowStepPatch,
  WorkflowStepRecord,
} from '../../../../domain/workflow/run/workflow-run.ts';
import type { WorkflowStepsTable } from '../../../persistence/schema/org-db.workflows.ts';
import { parseJsonColumn } from './workflow-sql.mapping.ts';

export type WorkflowStepRow = Selectable<WorkflowStepsTable>;

const PENDING_KEY_ENVELOPE = '$pendingIdempotencyKey';

function encodeJson(value: unknown): string {
  const text = JSON.stringify(value ?? null);
  return text === undefined ? 'null' : text;
}

function encodeNullableJson(value: unknown): string | null {
  return value === null || value === undefined ? null : encodeJson(value);
}

function parseRecord(raw: string | null): Record<string, unknown> | null {
  const parsed = parseJsonColumn(raw);
  return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : null;
}

function decodeLegacyStepError(raw: string | null): {
  error: WorkflowRunError | null;
  pendingIdempotencyKey: string | null;
} {
  if (raw === null) {
    return { error: null, pendingIdempotencyKey: null };
  }
  const parsed = parseRecord(raw);
  if (
    parsed !== null &&
    typeof parsed[PENDING_KEY_ENVELOPE] === 'string' &&
    Object.keys(parsed).every((key) => key === PENDING_KEY_ENVELOPE || key === 'error')
  ) {
    return {
      error: (parsed.error ?? null) as WorkflowRunError | null,
      pendingIdempotencyKey: parsed[PENDING_KEY_ENVELOPE] as string,
    };
  }
  return {
    error: (parseJsonColumn(raw) as WorkflowRunError | null) ?? null,
    pendingIdempotencyKey: null,
  };
}

/**
 * Reads the step error and its pending idempotency key. New rows keep the key in
 * `workflow_steps.pending_idempotency_key`; rows written before DB migration 0092
 * still carry the `$pendingIdempotencyKey` envelope inside `error_json`, which is
 * accepted here as a read-only fallback.
 */
export function decodeStepError(
  raw: string | null,
  columnPendingIdempotencyKey: string | null = null,
): {
  error: WorkflowRunError | null;
  pendingIdempotencyKey: string | null;
} {
  const legacy = decodeLegacyStepError(raw);
  if (columnPendingIdempotencyKey !== null) {
    return { error: legacy.error, pendingIdempotencyKey: columnPendingIdempotencyKey };
  }
  return legacy;
}

/** Normalized `error_json` never carries the legacy `$pendingIdempotencyKey` envelope. */
export function encodeStepError(error: WorkflowRunError | null): string | null {
  return error === null ? null : encodeJson(error);
}

export function stepFromRow(row: WorkflowStepRow): WorkflowStepRecord {
  const decoded = decodeStepError(row.error_json, row.pending_idempotency_key ?? null);
  const output = row.output_json === null ? undefined : parseJsonColumn(row.output_json);
  const input = parseJsonColumn(row.input_json);
  const refs = parseJsonColumn(row.artifact_refs_json);
  return {
    id: row.id,
    runId: row.run_id,
    pathKey: row.path_key,
    nodeId: row.node_id,
    nodeType: row.node_type as WorkflowNodeType,
    status: row.status as WorkflowStepStatus,
    currentAttempt: Number(row.current_attempt ?? 0),
    inputHash: row.input_hash,
    ...(input === undefined ? {} : { input }),
    ...(output === undefined ? {} : { output }),
    artifactRefs: Array.isArray(refs)
      ? refs.filter((item): item is string => typeof item === 'string')
      : [],
    error: decoded.error,
    startedAt: row.started_at,
    settledAt: row.settled_at,
    pendingIdempotencyKey: decoded.pendingIdempotencyKey,
  };
}

export function stepInsertValues(
  record: WorkflowStepRecord,
  orgId: string,
): Omit<WorkflowStepRow, 'current_attempt'> & { current_attempt: number } {
  return {
    id: record.id,
    org_id: orgId,
    run_id: record.runId,
    path_key: record.pathKey,
    node_id: record.nodeId,
    node_type: record.nodeType,
    status: record.status,
    current_attempt: record.currentAttempt,
    input_hash: record.inputHash,
    input_json: encodeJson(record.input),
    output_json: encodeNullableJson(record.output),
    artifact_refs_json: encodeJson(record.artifactRefs),
    error_json: encodeStepError(record.error),
    started_at: record.startedAt,
    settled_at: record.settledAt,
    pending_idempotency_key: record.pendingIdempotencyKey ?? null,
  };
}

interface ResolvedStepPatchState {
  error: WorkflowRunError | null;
  pendingIdempotencyKey: string | null;
}

function resolveStepPatchState(
  current: WorkflowStepRow,
  patch: WorkflowStepPatch,
): ResolvedStepPatchState {
  const decoded = decodeStepError(current.error_json, current.pending_idempotency_key ?? null);
  const error = 'error' in patch ? (patch.error ?? null) : decoded.error;
  const pendingIdempotencyKey =
    'pendingIdempotencyKey' in patch
      ? (patch.pendingIdempotencyKey ?? null)
      : decoded.pendingIdempotencyKey;
  return { error, pendingIdempotencyKey };
}

function applyStepPatchColumns(
  patch: WorkflowStepPatch,
  values: Updateable<WorkflowStepsTable>,
): void {
  if ('status' in patch && patch.status !== undefined) {
    values.status = patch.status;
  }
  if ('currentAttempt' in patch && patch.currentAttempt !== undefined) {
    values.current_attempt = patch.currentAttempt;
  }
  if ('inputHash' in patch && patch.inputHash !== undefined) {
    values.input_hash = patch.inputHash;
  }
  if ('input' in patch) {
    values.input_json = encodeJson(patch.input);
  }
  if ('output' in patch) {
    values.output_json = encodeNullableJson(patch.output);
  }
  if ('artifactRefs' in patch && patch.artifactRefs !== undefined) {
    values.artifact_refs_json = encodeJson(patch.artifactRefs);
  }
}

function applyStepPatchError(
  patch: WorkflowStepPatch,
  state: ResolvedStepPatchState,
  values: Updateable<WorkflowStepsTable>,
): void {
  if ('error' in patch || 'pendingIdempotencyKey' in patch) {
    values.error_json = encodeStepError(state.error);
    values.pending_idempotency_key = state.pendingIdempotencyKey;
  }
  if ('startedAt' in patch) {
    values.started_at = patch.startedAt ?? null;
  }
  if ('settledAt' in patch) {
    values.settled_at = patch.settledAt ?? null;
  }
}

export function stepPatchValues(
  current: WorkflowStepRow,
  patch: WorkflowStepPatch,
): Updateable<WorkflowStepsTable> {
  const state = resolveStepPatchState(current, patch);
  const values: Updateable<WorkflowStepsTable> = {};
  applyStepPatchColumns(patch, values);
  applyStepPatchError(patch, state, values);
  return values;
}
