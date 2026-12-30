import { type AnySQLiteColumn, index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { agentsTable } from './agents.ts';
import { threadsTable } from './threads.ts';

export const runsTable = sqliteTable(
  'runs',
  {
    runId: text('run_id').primaryKey(),
    orgId: text('org_id').notNull(),
    threadId: text('thread_id')
      .notNull()
      .references((): AnySQLiteColumn => threadsTable.id, { onDelete: 'cascade' }),
    agentId: text('agent_id').references((): AnySQLiteColumn => agentsTable.id, {
      onDelete: 'set null',
    }),
    agentName: text('agent_name').notNull(),
    status: text('status').notNull(),
    interruptId: text('interrupt_id'),
    waitFireAt: integer('wait_fire_at'),
    wakeKey: text('wake_key'),
    parentRunId: text('parent_run_id'),
    attempt: integer('attempt').notNull().default(1),
    leaseInstanceId: text('lease_instance_id'),
    leaseExpiresAt: integer('lease_expires_at'),
    leaseEpoch: integer('lease_epoch').notNull().default(0),
    lastSeq: integer('last_seq').notNull().default(0),
    startThreadSeq: integer('start_thread_seq').notNull().default(0),
    endThreadSeq: integer('end_thread_seq'),
    rootRunId: text('root_run_id'),
    startedByUserId: text('started_by_user_id'),
    via: text('via').notNull().default('direct'),
    onNodeId: text('on_node_id'),
    environment: text('environment'),
    purpose: text('purpose'),
    triggerInstanceId: text('trigger_instance_id'),
    stopReason: text('stop_reason'),
    startedAt: text('started_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    claimIdx: index('runs_claim_idx').on(table.orgId, table.status, table.createdAt),
    askTtlIdx: index('runs_ask_ttl_idx').on(table.orgId, table.status, table.updatedAt),
    waitFireIdx: index('runs_wait_fire_idx').on(table.orgId, table.status, table.waitFireAt),
    wakeKeyIdx: index('runs_wake_key_idx').on(table.orgId, table.status, table.wakeKey),
    threadIdx: index('runs_thread_idx').on(table.orgId, table.threadId),
    threadStartSeqIdx: index('runs_thread_start_seq_idx').on(
      table.orgId,
      table.threadId,
      table.startThreadSeq,
    ),
    rootRunIdx: index('runs_root_run_idx').on(table.orgId, table.rootRunId),
    parentIdx: index('runs_parent_idx').on(table.orgId, table.parentRunId, table.createdAt),
  }),
);

export type RunRow = typeof runsTable.$inferSelect;
export type RunInsert = typeof runsTable.$inferInsert;
