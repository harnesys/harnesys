import {
  type AnySQLiteColumn,
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { workflowRunsTable } from './workflows.ts';

export const workflowStepsTable = sqliteTable(
  'workflow_steps',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    runId: text('run_id')
      .notNull()
      .references((): AnySQLiteColumn => workflowRunsTable.id, { onDelete: 'cascade' }),
    pathKey: text('path_key').notNull(),
    nodeId: text('node_id').notNull(),
    nodeType: text('node_type').notNull(),
    status: text('status').notNull(),
    currentAttempt: integer('current_attempt').notNull().default(0),
    inputHash: text('input_hash').notNull(),
    inputJson: text('input_json').notNull().default('{}'),
    outputJson: text('output_json'),
    artifactRefsJson: text('artifact_refs_json').notNull().default('[]'),
    errorJson: text('error_json'),
    startedAt: text('started_at'),
    settledAt: text('settled_at'),
    pendingIdempotencyKey: text('pending_idempotency_key'),
  },
  (table) => ({
    runPathUnique: uniqueIndex('workflow_steps_run_path_unique').on(table.runId, table.pathKey),
    orgRunIdx: index('workflow_steps_org_run_idx').on(table.orgId, table.runId),
  }),
);

export const workflowStepAttemptsTable = sqliteTable(
  'workflow_step_attempts',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    stepId: text('step_id')
      .notNull()
      .references((): AnySQLiteColumn => workflowStepsTable.id, { onDelete: 'cascade' }),
    attempt: integer('attempt').notNull(),
    status: text('status').notNull(),
    errorJson: text('error_json'),
    stallReason: text('stall_reason'),
    childRunId: text('child_run_id'),
    childThreadId: text('child_thread_id'),
    childWorkflowRunId: text('child_workflow_run_id'),
    scriptRunId: text('script_run_id'),
    humanTaskId: text('human_task_id'),
    idempotencyKey: text('idempotency_key'),
    costUsd: real('cost_usd').notNull().default(0),
    tokens: integer('tokens').notNull().default(0),
    cacheReadTokens: integer('cache_read_tokens').notNull().default(0),
    cacheWriteTokens: integer('cache_write_tokens').notNull().default(0),
    startedAt: text('started_at').notNull(),
    settledAt: text('settled_at'),
    durationMs: integer('duration_ms'),
  },
  (table) => ({
    stepAttemptUnique: uniqueIndex('workflow_step_attempts_step_attempt_unique').on(
      table.stepId,
      table.attempt,
    ),
    orgStepIdx: index('workflow_step_attempts_org_step_idx').on(table.orgId, table.stepId),
  }),
);

export const workflowRunAmendmentsTable = sqliteTable(
  'workflow_run_amendments',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    runId: text('run_id')
      .notNull()
      .references((): AnySQLiteColumn => workflowRunsTable.id, { onDelete: 'cascade' }),
    baseVersionId: text('base_version_id').notNull(),
    previousAmendmentId: text('previous_amendment_id'),
    derivedSpecJson: text('derived_spec_json').notNull(),
    patchJson: text('patch_json').notNull().default('[]'),
    createdBy: text('created_by'),
    reason: text('reason').notNull().default(''),
    createdAt: text('created_at').notNull(),
  },
  (table) => ({
    orgRunIdx: index('workflow_run_amendments_org_run_idx').on(
      table.orgId,
      table.runId,
      table.createdAt,
    ),
  }),
);

export const workflowHumanTasksTable = sqliteTable(
  'workflow_human_tasks',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    runId: text('run_id')
      .notNull()
      .references((): AnySQLiteColumn => workflowRunsTable.id, { onDelete: 'cascade' }),
    stepId: text('step_id')
      .notNull()
      .references((): AnySQLiteColumn => workflowStepsTable.id, { onDelete: 'cascade' }),
    pathKey: text('path_key'),
    kind: text('kind').notNull(),
    schemaJson: text('schema_json'),
    payloadJson: text('payload_json').notNull(),
    assigneeJson: text('assignee_json'),
    status: text('status').notNull(),
    responseJson: text('response_json'),
    respondedBy: text('responded_by'),
    deadlineAt: text('deadline_at'),
    createdAt: text('created_at').notNull(),
    answeredAt: text('answered_at'),
  },
  (table) => ({
    orgStatusIdx: index('workflow_human_tasks_org_status_idx').on(table.orgId, table.status),
    runStepIdx: index('workflow_human_tasks_run_step_idx').on(table.runId, table.stepId),
  }),
);

export const workflowArtifactsTable = sqliteTable(
  'workflow_artifacts',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    runId: text('run_id')
      .notNull()
      .references((): AnySQLiteColumn => workflowRunsTable.id, { onDelete: 'cascade' }),
    stepId: text('step_id').references((): AnySQLiteColumn => workflowStepsTable.id, {
      onDelete: 'set null',
    }),
    pathKey: text('path_key'),
    name: text('name'),
    storageRef: text('storage_ref').notNull(),
    bytes: integer('bytes').notNull(),
    contentType: text('content_type').notNull(),
    retention: text('retention').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => ({
    orgRunIdx: index('workflow_artifacts_org_run_idx').on(
      table.orgId,
      table.runId,
      table.createdAt,
    ),
  }),
);

export const workflowEventsTable = sqliteTable(
  'workflow_events',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    runId: text('run_id')
      .notNull()
      .references((): AnySQLiteColumn => workflowRunsTable.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    type: text('type').notNull(),
    payloadJson: text('payload_json').notNull().default('{}'),
    createdAt: text('created_at').notNull(),
  },
  (table) => ({
    runSeqUnique: uniqueIndex('workflow_events_run_seq_unique').on(table.runId, table.seq),
  }),
);

export type WorkflowStepRow = typeof workflowStepsTable.$inferSelect;
export type WorkflowStepInsert = typeof workflowStepsTable.$inferInsert;
export type WorkflowStepAttemptRow = typeof workflowStepAttemptsTable.$inferSelect;
export type WorkflowStepAttemptInsert = typeof workflowStepAttemptsTable.$inferInsert;
export type WorkflowRunAmendmentRow = typeof workflowRunAmendmentsTable.$inferSelect;
export type WorkflowRunAmendmentInsert = typeof workflowRunAmendmentsTable.$inferInsert;
export type WorkflowHumanTaskRow = typeof workflowHumanTasksTable.$inferSelect;
export type WorkflowHumanTaskInsert = typeof workflowHumanTasksTable.$inferInsert;
export type WorkflowArtifactRow = typeof workflowArtifactsTable.$inferSelect;
export type WorkflowArtifactInsert = typeof workflowArtifactsTable.$inferInsert;
export type WorkflowEventRow = typeof workflowEventsTable.$inferSelect;
export type WorkflowEventInsert = typeof workflowEventsTable.$inferInsert;
