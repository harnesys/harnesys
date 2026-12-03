import { index, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const issueAssignmentsTable = sqliteTable(
  'issue_assignments',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    issueId: text('issue_id').notNull(),
    fromActorId: text('from_actor_id'),
    toActorId: text('to_actor_id'),
    byActorId: text('by_actor_id'),
    reason: text('reason').notNull(),
    ruleId: text('rule_id'),
    escalationEventId: text('escalation_event_id'),
    note: text('note'),
    createdAt: text('created_at').notNull(),
  },
  (table) => ({
    issueIdx: index('issue_assignments_issue_idx').on(table.orgId, table.issueId, table.createdAt),
    toActorIdx: index('issue_assignments_to_actor_idx').on(
      table.orgId,
      table.toActorId,
      table.createdAt,
    ),
  }),
);

export type IssueAssignmentRow = typeof issueAssignmentsTable.$inferSelect;
export type IssueAssignmentInsert = typeof issueAssignmentsTable.$inferInsert;
