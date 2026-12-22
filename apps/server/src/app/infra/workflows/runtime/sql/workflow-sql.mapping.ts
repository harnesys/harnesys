import type {
  ActorRef,
  WorkflowBudget,
  WorkflowOutcome,
  WorkflowRunError,
  WorkflowRunErrorCode,
  WorkflowRunOrigin,
  WorkflowRunOriginRef,
  WorkflowRunStatus,
  WorkflowRunUsage,
  WorkflowStopReason,
} from '@harnesys/contracts';
import type { Selectable, Updateable } from 'kysely';
import type {
  WorkflowRunPatch,
  WorkflowRunRecord,
} from '../../../../domain/workflow/run/workflow-run.ts';
import { emptyRunUsage } from '../../../../domain/workflow/run/workflow-run.ts';
import type { WorkflowRunsTable } from '../../../persistence/schema/org-db.workflows.ts';

export type WorkflowRunRow = Selectable<WorkflowRunsTable>;

export function parseJsonColumn(raw: string | null): unknown {
  if (raw === null) {
    return null;
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function parseRecord(raw: string | null): Record<string, unknown> | null {
  const parsed = parseJsonColumn(raw);
  return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : null;
}

function encodeJson(value: unknown): string {
  const text = JSON.stringify(value ?? null);
  return text === undefined ? 'null' : text;
}

function encodeNullableJson(value: unknown): string | null {
  return value === null || value === undefined ? null : encodeJson(value);
}

function parseOptionalObject<T>(raw: string | null): T | undefined {
  const record = parseRecord(raw);
  if (record === null || Object.keys(record).length === 0) {
    return undefined;
  }
  return record as T;
}

function parseActorRef(raw: string | null): ActorRef | null {
  const record = parseRecord(raw);
  return record === null ? null : (record as ActorRef);
}

export function usageFromRow(row: WorkflowRunRow): WorkflowRunUsage {
  return {
    usd: Number(row.usage_usd ?? 0),
    tokens: Number(row.usage_tokens ?? 0),
    steps: Number(row.usage_steps ?? 0),
    agentCalls: Number(row.usage_agent_calls ?? 0),
    cacheReadTokens: Number(row.usage_cache_read_tokens ?? 0),
    cacheWriteTokens: Number(row.usage_cache_write_tokens ?? 0),
  };
}

export function runFromRow(row: WorkflowRunRow): WorkflowRunRecord {
  const error =
    row.error_json === null ? null : (parseJsonColumn(row.error_json) as WorkflowRunError | null);
  return {
    id: row.id,
    orgId: row.org_id,
    definitionId: row.definition_id,
    versionId: row.version_id,
    currentAmendmentId: row.current_amendment_id,
    origin: row.origin as WorkflowRunOrigin,
    ...(parseOptionalObject<WorkflowRunOriginRef>(row.origin_ref_json) === undefined
      ? {}
      : { originRef: parseOptionalObject<WorkflowRunOriginRef>(row.origin_ref_json) }),
    initiator: parseActorRef(row.initiator_json),
    status: row.status as WorkflowRunStatus,
    outcome: row.outcome as WorkflowOutcome | null,
    inputs: parseJsonColumn(row.inputs_json),
    outputs: row.outputs_json === null ? null : parseJsonColumn(row.outputs_json),
    verdict: row.verdict,
    ...(parseOptionalObject<WorkflowBudget>(row.budget_json) === undefined
      ? {}
      : { budget: parseOptionalObject<WorkflowBudget>(row.budget_json) }),
    usage: usageFromRow(row),
    parentRunId: row.parent_run_id,
    parentStepPath: row.parent_step_path,
    idempotencyKey: row.idempotency_key,
    leaseOwner: row.lease_owner,
    leaseExpiresAt: row.lease_expires_at,
    leaseEpoch: Number(row.lease_epoch ?? 0),
    stopReason: row.stop_reason as WorkflowStopReason | null,
    errorCode: row.error_code as WorkflowRunErrorCode | null,
    error,
    waitingReason: row.waiting_reason,
    archivedAt: row.archived_at ?? null,
    createdAt: row.created_at,
    startedAt: row.started_at,
    settledAt: row.settled_at,
  };
}

export function runInsertValues(
  record: WorkflowRunRecord,
): Omit<WorkflowRunRow, 'lease_epoch'> & { lease_epoch: number } {
  return {
    id: record.id,
    org_id: record.orgId,
    definition_id: record.definitionId,
    version_id: record.versionId,
    current_amendment_id: record.currentAmendmentId,
    origin: record.origin,
    origin_ref_json: encodeJson(record.originRef ?? {}),
    initiator_json: encodeNullableJson(record.initiator),
    status: record.status,
    outcome: record.outcome,
    verdict: record.verdict,
    inputs_json: encodeJson(record.inputs),
    outputs_json: encodeNullableJson(record.outputs),
    budget_json: encodeJson(record.budget ?? {}),
    usage_usd: record.usage.usd,
    usage_tokens: record.usage.tokens,
    usage_steps: record.usage.steps,
    usage_agent_calls: record.usage.agentCalls,
    usage_cache_read_tokens: record.usage.cacheReadTokens,
    usage_cache_write_tokens: record.usage.cacheWriteTokens,
    parent_run_id: record.parentRunId,
    parent_step_path: record.parentStepPath,
    idempotency_key: record.idempotencyKey,
    lease_owner: record.leaseOwner,
    lease_expires_at: record.leaseExpiresAt,
    lease_epoch: record.leaseEpoch,
    stop_reason: record.stopReason,
    error_code: record.errorCode,
    error_json: encodeNullableJson(record.error),
    waiting_reason: record.waitingReason,
    archived_at: record.archivedAt ?? null,
    created_at: record.createdAt,
    started_at: record.startedAt,
    settled_at: record.settledAt,
  };
}

function applyRunIdentityPatch(
  patch: WorkflowRunPatch,
  values: Updateable<WorkflowRunsTable>,
): void {
  if ('currentAmendmentId' in patch) {
    values.current_amendment_id = patch.currentAmendmentId ?? null;
  }
  if ('status' in patch && patch.status !== undefined) {
    values.status = patch.status;
  }
  if ('outcome' in patch) {
    values.outcome = patch.outcome ?? null;
  }
  if ('verdict' in patch) {
    values.verdict = patch.verdict ?? null;
  }
  if ('inputs' in patch) {
    values.inputs_json = encodeJson(patch.inputs);
  }
  if ('outputs' in patch) {
    values.outputs_json = encodeNullableJson(patch.outputs);
  }
  if ('budget' in patch) {
    values.budget_json = encodeJson(patch.budget ?? {});
  }
}

function applyRunExecutionPatch(
  patch: WorkflowRunPatch,
  values: Updateable<WorkflowRunsTable>,
): void {
  if ('usage' in patch && patch.usage !== undefined) {
    values.usage_usd = patch.usage.usd;
    values.usage_tokens = patch.usage.tokens;
    values.usage_steps = patch.usage.steps;
    values.usage_agent_calls = patch.usage.agentCalls;
    values.usage_cache_read_tokens = patch.usage.cacheReadTokens;
    values.usage_cache_write_tokens = patch.usage.cacheWriteTokens;
  }
  if ('stopReason' in patch) {
    values.stop_reason = patch.stopReason ?? null;
  }
  if ('errorCode' in patch) {
    values.error_code = patch.errorCode ?? null;
  }
  if ('error' in patch) {
    values.error_json = encodeNullableJson(patch.error);
  }
  if ('waitingReason' in patch) {
    values.waiting_reason = patch.waitingReason ?? null;
  }
  if ('archivedAt' in patch) {
    values.archived_at = patch.archivedAt ?? null;
  }
  if ('startedAt' in patch) {
    values.started_at = patch.startedAt ?? null;
  }
  if ('settledAt' in patch) {
    values.settled_at = patch.settledAt ?? null;
  }
}

export function runPatchValues(patch: WorkflowRunPatch): Updateable<WorkflowRunsTable> {
  const values: Updateable<WorkflowRunsTable> = {};
  applyRunIdentityPatch(patch, values);
  applyRunExecutionPatch(patch, values);
  return values;
}

export function emptyUsage(): WorkflowRunUsage {
  return emptyRunUsage();
}
