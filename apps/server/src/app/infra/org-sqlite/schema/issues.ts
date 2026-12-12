import { sql } from 'drizzle-orm';
import {
  type AnySQLiteColumn,
  check,
  index,
  integer,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core';
import { actorsTable } from './actors.ts';
import { issueBoardsTable } from './issue-boards.ts';

export const issuesTable = sqliteTable(
  'issues',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    boardId: text('board_id')
      .notNull()
      .references((): AnySQLiteColumn => issueBoardsTable.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    statusKey: text('status_key').notNull(),
    priority: integer('priority').notNull().default(3),
    type: text('type', {
      enum: [
        'initiative',
        'epic',
        'story',
        'task',
        'bug',
        'research',
        'feature',
        'improvement',
        'review',
      ],
    })
      .notNull()
      .default('task'),
    assigneeActorId: text('assignee_actor_id').references((): AnySQLiteColumn => actorsTable.id, {
      onDelete: 'set null',
    }),
    assignedByActorId: text('assigned_by_actor_id').references(
      (): AnySQLiteColumn => actorsTable.id,
      { onDelete: 'set null' },
    ),
    assignedAt: text('assigned_at'),
    createdByActorId: text('created_by_actor_id').references(
      (): AnySQLiteColumn => actorsTable.id,
      { onDelete: 'set null' },
    ),
    labels: text('labels').notNull().default('[]'),
    parentIssueId: text('parent_issue_id'),
    startDate: text('start_date'),
    dueDate: text('due_date'),
    closedAt: text('closed_at'),
    fireTrail: text('fire_trail').notNull().default('[]'),
    blockedReason: text('blocked_reason'),
    retryAt: text('retry_at'),
    sourceId: text('source_id'),
    workspaceSubpath: text('workspace_subpath'),
    worktreeBaseBranch: text('worktree_base_branch'),
    branch: text('branch'),
    worktreeOnStatus: text('worktree_on_status'),
    archivedAt: text('archived_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    typeCheck: check(
      'issues_type_check',
      sql`${table.type} IN ('initiative', 'epic', 'story', 'task', 'bug', 'research', 'feature', 'improvement', 'review')`,
    ),
    priorityCheck: check('issues_priority_check', sql`${table.priority} BETWEEN 1 AND 4`),
    orgIdx: index('issues_org_idx').on(table.orgId, table.statusKey),
    boardIdx: index('issues_board_idx').on(table.orgId, table.boardId, table.statusKey),
    assigneeActorIdx: index('issues_assignee_actor_idx').on(table.orgId, table.assigneeActorId),
    openUnassignedIdx: index('issues_open_unassigned_idx')
      .on(table.orgId, table.updatedAt)
      .where(
        sql`${table.assigneeActorId} IS NULL AND ${table.closedAt} IS NULL AND ${table.archivedAt} IS NULL`,
      ),
    parentIdx: index('issues_parent_idx').on(table.orgId, table.parentIssueId),
  }),
);

export type IssueRow = typeof issuesTable.$inferSelect;
export type IssueInsertRow = typeof issuesTable.$inferInsert;
