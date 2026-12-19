import { sql } from 'drizzle-orm';
import {
  type AnySQLiteColumn,
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { actorsTable } from './actors.ts';
import { agentsTable } from './agents.ts';
import { issuesTable } from './issues.ts';

export const threadsTable = sqliteTable(
  'threads',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    title: text('title').notNull(),
    kind: text('kind').notNull().default('chat'),
    visibility: text('visibility', { enum: ['org', 'members'] })
      .notNull()
      .default('org'),
    dmKey: text('dm_key'),
    autoReplyAgentId: text('auto_reply_agent_id').references(
      (): AnySQLiteColumn => agentsTable.id,
      {
        onDelete: 'set null',
      },
    ),
    policy: text('policy').notNull().default('{"version":1}'),
    lastThreadSeq: integer('last_thread_seq').notNull().default(0),
    conversationCount: integer('conversation_count').notNull().default(0),
    parentThreadId: text('parent_thread_id').references((): AnySQLiteColumn => threadsTable.id, {
      onDelete: 'set null',
    }),
    forkAt: text('fork_at'),
    inheritedEventCount: text('inherited_event_count').notNull().default('0'),
    metadata: text('metadata').notNull().default('{}'),
    issueId: text('issue_id').references((): AnySQLiteColumn => issuesTable.id, {
      onDelete: 'cascade',
    }),
    runProfileId: text('run_profile_id'),
    runDirectory: text('run_directory'),
    workspaceRef: text('workspace_ref'),
    archivedAt: text('archived_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    visibilityCheck: check(
      'threads_visibility_check',
      sql`${table.visibility} IN ('org', 'members')`,
    ),
    orgIdx: index('threads_org_idx').on(table.orgId),
    issueIdx: index('threads_issue_idx').on(table.issueId),
    dmKeyUnique: uniqueIndex('threads_dm_key_unique')
      .on(table.orgId, table.dmKey)
      .where(sql`dm_key IS NOT NULL`),
  }),
);

export const threadMembersTable = sqliteTable(
  'thread_members',
  {
    orgId: text('org_id').notNull(),
    threadId: text('thread_id')
      .notNull()
      .references((): AnySQLiteColumn => threadsTable.id, { onDelete: 'cascade' }),
    actorId: text('actor_id')
      .notNull()
      .references((): AnySQLiteColumn => actorsTable.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['owner', 'member'] })
      .notNull()
      .default('member'),
    joinedAt: text('joined_at').notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.orgId, table.threadId, table.actorId] }),
    roleCheck: check('thread_members_role_check', sql`${table.role} IN ('owner', 'member')`),
    actorIdx: index('thread_members_actor_idx').on(table.orgId, table.actorId, table.threadId),
  }),
);

export const threadReadStatesTable = sqliteTable(
  'thread_read_states',
  {
    orgId: text('org_id').notNull(),
    threadId: text('thread_id')
      .notNull()
      .references((): AnySQLiteColumn => threadsTable.id, { onDelete: 'cascade' }),
    actorId: text('actor_id')
      .notNull()
      .references((): AnySQLiteColumn => actorsTable.id, { onDelete: 'cascade' }),
    lastSeenAt: text('last_seen_at').notNull(),
    mutedAt: text('muted_at'),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.orgId, table.threadId, table.actorId] }),
  }),
);

export type ThreadRow = typeof threadsTable.$inferSelect;
export type ThreadInsert = typeof threadsTable.$inferInsert;
export type ThreadMemberRow = typeof threadMembersTable.$inferSelect;
export type ThreadReadStateRow = typeof threadReadStatesTable.$inferSelect;
