import type {
  ActorRef,
  WorkflowAmendmentPatchOp,
  WorkflowEventType,
  WorkflowHumanAssignee,
  WorkflowHumanTaskKind,
  WorkflowHumanTaskPayload,
  WorkflowHumanTaskResponse,
  WorkflowHumanTaskStatus,
  WorkflowJsonSchema,
  WorkflowOutcome,
  WorkflowSpec,
  WorkflowStopReason,
} from '@harnesys/contracts';
import type { Selectable, Updateable } from 'kysely';
import type { WorkflowHumanTaskPatch } from '../../../../domain/workflow/run/workflow-human-task-repository.port.ts';
import type {
  WorkflowAmendmentRecord,
  WorkflowArtifactRecord,
  WorkflowEventRecord,
  WorkflowHumanTaskRecord,
} from '../../../../domain/workflow/run/workflow-run.ts';
import type {
  WorkflowArtifactsTable,
  WorkflowEventsTable,
  WorkflowHumanTasksTable,
  WorkflowRunAmendmentsTable,
} from '../../../persistence/schema/org-db.workflows.ts';
import { parseJsonColumn } from './workflow-sql.mapping.ts';

export type WorkflowAmendmentRow = Selectable<WorkflowRunAmendmentsTable>;
export type WorkflowHumanTaskRow = Selectable<WorkflowHumanTasksTable>;
export type WorkflowArtifactRow = Selectable<WorkflowArtifactsTable>;
export type WorkflowEventRow = Selectable<WorkflowEventsTable>;

function encode(value: unknown): string {
  const text = JSON.stringify(value ?? null);
  return text === undefined ? 'null' : text;
}

function encodeNullable(value: unknown): string | null {
  return value === null || value === undefined ? null : encode(value);
}

export function amendmentFromRow(
  row: WorkflowAmendmentRow,
  createdBy: ActorRef | null,
): WorkflowAmendmentRecord {
  const patch = Array.isArray(parseJsonColumn(row.patch_json))
    ? (parseJsonColumn(row.patch_json) as WorkflowAmendmentPatchOp[])
    : [];
  return {
    id: row.id,
    runId: row.run_id,
    baseVersionId: row.base_version_id,
    previousAmendmentId: row.previous_amendment_id,
    derivedSpec: parseJsonColumn(row.derived_spec_json) as WorkflowSpec,
    patch,
    createdBy,
    ...(row.reason.length > 0 ? { reason: row.reason } : {}),
    createdAt: row.created_at,
  };
}

export function amendmentInsertValues(record: WorkflowAmendmentRecord, orgId: string) {
  return {
    id: record.id,
    org_id: orgId,
    run_id: record.runId,
    base_version_id: record.baseVersionId,
    previous_amendment_id: record.previousAmendmentId ?? null,
    derived_spec_json: encode(record.derivedSpec),
    patch_json: encode(record.patch),
    created_by: record.createdBy?.id ?? null,
    reason: record.reason ?? '',
    created_at: record.createdAt,
  };
}

export function humanTaskFromRow(
  row: WorkflowHumanTaskRow,
  respondedBy: ActorRef | null,
): WorkflowHumanTaskRecord {
  const schemaRaw =
    row.schema_json === null
      ? null
      : (parseJsonColumn(row.schema_json) as WorkflowJsonSchema | null);
  const assignee =
    row.assignee_json === null
      ? undefined
      : (parseJsonColumn(row.assignee_json) as WorkflowHumanAssignee | null);
  const response =
    row.response_json === null
      ? null
      : (parseJsonColumn(row.response_json) as WorkflowHumanTaskResponse | null);
  return {
    id: row.id,
    orgId: row.org_id,
    runId: row.run_id,
    stepId: row.step_id,
    ...(row.path_key === null ? {} : { pathKey: row.path_key }),
    kind: row.kind as WorkflowHumanTaskKind,
    ...(schemaRaw === null ? {} : { schema: schemaRaw }),
    payload: parseJsonColumn(row.payload_json) as WorkflowHumanTaskPayload,
    ...(assignee === undefined ? {} : { assignee }),
    status: row.status as WorkflowHumanTaskStatus,
    response,
    respondedBy,
    deadlineAt: row.deadline_at,
    createdAt: row.created_at,
    answeredAt: row.answered_at,
  };
}

export function humanTaskInsertValues(record: WorkflowHumanTaskRecord) {
  return {
    id: record.id,
    org_id: record.orgId,
    run_id: record.runId,
    step_id: record.stepId,
    path_key: record.pathKey ?? null,
    kind: record.kind,
    schema_json: encodeNullable(record.schema ?? null),
    payload_json: encode(record.payload),
    assignee_json: encodeNullable(record.assignee ?? null),
    status: record.status,
    response_json: encodeNullable(record.response ?? null),
    responded_by: record.respondedBy?.id ?? null,
    deadline_at: record.deadlineAt ?? null,
    created_at: record.createdAt,
    answered_at: record.answeredAt ?? null,
  };
}

export function humanTaskPatchValues(
  patch: WorkflowHumanTaskPatch,
): Updateable<WorkflowHumanTasksTable> {
  const values: Updateable<WorkflowHumanTasksTable> = {};
  if ('status' in patch && patch.status !== undefined) {
    values.status = patch.status;
  }
  if ('response' in patch) {
    values.response_json = encodeNullable(patch.response ?? null);
  }
  if ('respondedBy' in patch) {
    values.responded_by = patch.respondedBy?.id ?? null;
  }
  if ('answeredAt' in patch) {
    values.answered_at = patch.answeredAt ?? null;
  }
  if ('deadlineAt' in patch) {
    values.deadline_at = patch.deadlineAt ?? null;
  }
  return values;
}

export function artifactFromRow(row: WorkflowArtifactRow): WorkflowArtifactRecord {
  return {
    id: row.id,
    orgId: row.org_id,
    runId: row.run_id,
    ...(row.step_id === null ? {} : { stepId: row.step_id }),
    ...(row.path_key === null ? {} : { pathKey: row.path_key }),
    ...(row.name === null ? {} : { name: row.name }),
    storageRef: row.storage_ref,
    bytes: Number(row.bytes),
    contentType: row.content_type,
    retention: row.retention,
    createdAt: row.created_at,
  };
}

export function artifactInsertValues(record: WorkflowArtifactRecord) {
  return {
    id: record.id,
    org_id: record.orgId,
    run_id: record.runId,
    step_id: record.stepId ?? null,
    path_key: record.pathKey ?? null,
    name: record.name ?? null,
    storage_ref: record.storageRef,
    bytes: record.bytes,
    content_type: record.contentType,
    retention: record.retention,
    created_at: record.createdAt,
  };
}

export function eventFromRow(row: WorkflowEventRow): WorkflowEventRecord {
  return {
    id: row.id,
    runId: row.run_id,
    seq: Number(row.seq),
    type: row.type as WorkflowEventType,
    payload: parseJsonColumn(row.payload_json),
    createdAt: row.created_at,
  };
}

export function eventInsertValues(input: {
  id: string;
  orgId: string;
  runId: string;
  seq: number;
  type: string;
  payload: unknown;
  createdAt: string;
}) {
  return {
    id: input.id,
    org_id: input.orgId,
    run_id: input.runId,
    seq: input.seq,
    type: input.type,
    payload_json: encode(input.payload),
    created_at: input.createdAt,
  };
}

export type { WorkflowOutcome, WorkflowStopReason };
