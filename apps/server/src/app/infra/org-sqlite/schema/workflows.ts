import { sql } from 'drizzle-orm';
import {
  type AnySQLiteColumn,
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const workflowDefinitionsTable = sqliteTable(
  'workflow_definitions',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    tagsJson: text('tags_json').notNull().default('[]'),
    status: text('status').notNull(),
    activeVersionId: text('active_version_id'),
    createdBy: text('created_by'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    archivedAt: text('archived_at'),
  },
  (table) => ({
    orgSlugUnique: uniqueIndex('workflow_definitions_org_slug_unique').on(table.orgId, table.slug),
    orgUpdatedIdx: index('workflow_definitions_org_updated_idx').on(table.orgId, table.updatedAt),
  }),
);

export const workflowVersionsTable = sqliteTable(
  'workflow_versions',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    definitionId: text('definition_id')
      .notNull()
      .references((): AnySQLiteColumn => workflowDefinitionsTable.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull(),
    status: text('status').notNull(),
    specJson: text('spec_json').notNull(),
    inputSchemaJson: text('input_schema_json').notNull().default('{}'),
    outputSchemaJson: text('output_schema_json').notNull().default('{}'),
    capabilitiesJson: text('capabilities_json').notNull().default('{}'),
    contentHash: text('content_hash').notNull(),
    changeNote: text('change_note'),
    publishedAt: text('published_at'),
    publishedBy: text('published_by'),
    createdAt: text('created_at').notNull(),
  },
  (table) => ({
    definitionVersionUnique: uniqueIndex('workflow_versions_definition_version_unique').on(
      table.definitionId,
      table.versionNumber,
    ),
    orgDefinitionIdx: index('workflow_versions_org_definition_idx').on(
      table.orgId,
      table.definitionId,
    ),
  }),
);

export const workflowTemplatesTable = sqliteTable(
  'workflow_templates',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    tagsJson: text('tags_json').notNull().default('[]'),
    specJson: text('spec_json').notNull(),
    createdBy: text('created_by'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    orgUpdatedIdx: index('workflow_templates_org_updated_idx').on(table.orgId, table.updatedAt),
  }),
);

export const workflowRunsTable = sqliteTable(
  'workflow_runs',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    definitionId: text('definition_id').notNull(),
    versionId: text('version_id').notNull(),
    currentAmendmentId: text('current_amendment_id'),
    origin: text('origin').notNull(),
    originRefJson: text('origin_ref_json').notNull().default('{}'),
    initiatorJson: text('initiator_json'),
    status: text('status').notNull(),
    outcome: text('outcome'),
    verdict: text('verdict'),
    inputsJson: text('inputs_json').notNull().default('{}'),
    outputsJson: text('outputs_json'),
    budgetJson: text('budget_json').notNull().default('{}'),
    usageUsd: real('usage_usd').notNull().default(0),
    usageTokens: integer('usage_tokens').notNull().default(0),
    usageSteps: integer('usage_steps').notNull().default(0),
    usageAgentCalls: integer('usage_agent_calls').notNull().default(0),
    usageCacheReadTokens: integer('usage_cache_read_tokens').notNull().default(0),
    usageCacheWriteTokens: integer('usage_cache_write_tokens').notNull().default(0),
    parentRunId: text('parent_run_id'),
    parentStepPath: text('parent_step_path'),
    idempotencyKey: text('idempotency_key'),
    leaseOwner: text('lease_owner'),
    leaseExpiresAt: text('lease_expires_at'),
    leaseEpoch: integer('lease_epoch').notNull().default(0),
    stopReason: text('stop_reason'),
    errorCode: text('error_code'),
    errorJson: text('error_json'),
    waitingReason: text('waiting_reason'),
    createdAt: text('created_at').notNull(),
    startedAt: text('started_at'),
    settledAt: text('settled_at'),
    archivedAt: text('archived_at'),
  },
  (table) => ({
    orgIdempotencyKeyUnique: uniqueIndex('workflow_runs_org_idempotency_key_unique')
      .on(table.orgId, table.idempotencyKey)
      .where(sql`idempotency_key IS NOT NULL`),
    orgStatusIdx: index('workflow_runs_org_status_idx').on(table.orgId, table.status),
    orgDefinitionIdx: index('workflow_runs_org_definition_idx').on(
      table.orgId,
      table.definitionId,
      table.createdAt,
    ),
    orgCreatedIdx: index('workflow_runs_org_created_idx').on(table.orgId, table.createdAt),
    parentIdx: index('workflow_runs_parent_idx').on(table.orgId, table.parentRunId),
    leaseIdx: index('workflow_runs_lease_idx').on(table.orgId, table.status, table.leaseExpiresAt),
  }),
);

export type WorkflowDefinitionRow = typeof workflowDefinitionsTable.$inferSelect;
export type WorkflowDefinitionInsert = typeof workflowDefinitionsTable.$inferInsert;
export type WorkflowVersionRow = typeof workflowVersionsTable.$inferSelect;
export type WorkflowVersionInsert = typeof workflowVersionsTable.$inferInsert;
export type WorkflowTemplateRow = typeof workflowTemplatesTable.$inferSelect;
export type WorkflowTemplateInsert = typeof workflowTemplatesTable.$inferInsert;
export type WorkflowRunRow = typeof workflowRunsTable.$inferSelect;
export type WorkflowRunInsert = typeof workflowRunsTable.$inferInsert;
