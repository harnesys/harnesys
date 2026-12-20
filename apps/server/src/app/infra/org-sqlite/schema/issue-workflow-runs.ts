import { sql } from 'drizzle-orm';
import { index, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const issueWorkflowRunsTable = sqliteTable(
  'issue_workflow_runs',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    boardId: text('board_id').notNull(),
    issueId: text('issue_id').notNull(),
    ruleId: text('rule_id'),
    step: text('step').notNull(),
    workflowId: text('workflow_id').notNull(),
    workflowVersionId: text('workflow_version_id').notNull(),
    runId: text('run_id').notNull(),
    phase: text('phase').notNull(),
    requestedStatus: text('requested_status').notNull(),
    status: text('status').notNull(),
    outcome: text('outcome'),
    verdict: text('verdict'),
    resultJson: text('result_json'),
    error: text('error'),
    matchedRuleId: text('matched_rule_id'),
    handledAt: text('handled_at'),
    idempotencyKey: text('idempotency_key').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    orgIdempotencyKeyUnique: uniqueIndex('issue_workflow_runs_org_idempotency_key_unique').on(
      table.orgId,
      table.idempotencyKey,
    ),
    activeStepUnique: uniqueIndex('issue_workflow_runs_active_step_unique')
      .on(table.orgId, table.issueId, table.step)
      .where(sql`status = 'running'`),
    issueIdx: index('issue_workflow_runs_issue_idx').on(
      table.orgId,
      table.issueId,
      table.createdAt,
    ),
    workflowIdx: index('issue_workflow_runs_workflow_idx').on(table.orgId, table.workflowId),
    unhandledIdx: index('issue_workflow_runs_unhandled_idx').on(
      table.orgId,
      table.status,
      table.handledAt,
      table.createdAt,
    ),
  }),
);

export type IssueWorkflowRunRow = typeof issueWorkflowRunsTable.$inferSelect;
export type IssueWorkflowRunInsert = typeof issueWorkflowRunsTable.$inferInsert;
