import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const issueScriptRunsTable = sqliteTable(
  'issue_script_runs',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    boardId: text('board_id').notNull(),
    issueId: text('issue_id').notNull(),
    ruleId: text('rule_id'),
    step: text('step').notNull(),
    command: text('command').notNull(),
    scriptJson: text('script_json').notNull(),
    phase: text('phase').notNull(),
    comment: text('comment').notNull(),
    verdictsJson: text('verdicts_json').notNull().default('[]'),
    requestedStatus: text('requested_status').notNull(),
    status: text('status').notNull(),
    outcome: text('outcome'),
    verdict: text('verdict'),
    exitCode: integer('exit_code'),
    durationMs: integer('duration_ms'),
    summary: text('summary'),
    diagnosticsJson: text('diagnostics_json'),
    stdoutTail: text('stdout_tail'),
    stderrTail: text('stderr_tail'),
    cwd: text('cwd'),
    matchedRuleId: text('matched_rule_id'),
    idempotencyKey: text('idempotency_key').notNull(),
    createdAt: text('created_at').notNull(),
    startedAt: text('started_at'),
    settledAt: text('settled_at'),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    issueIdx: index('issue_script_runs_issue_idx').on(table.orgId, table.issueId, table.createdAt),
    statusIdx: index('issue_script_runs_status_idx').on(table.orgId, table.status),
    idempotencyUnique: uniqueIndex('issue_script_runs_idempotency_key_unique').on(
      table.orgId,
      table.idempotencyKey,
    ),
  }),
);

export type IssueScriptRunRow = typeof issueScriptRunsTable.$inferSelect;
export type IssueScriptRunInsert = typeof issueScriptRunsTable.$inferInsert;
