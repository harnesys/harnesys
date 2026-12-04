import { integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const agentsTable = sqliteTable(
  'agents',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    name: text('name').notNull(),
    role: text('role').notNull(),
    instructions: text('instructions').notNull(),
    model: text('model').notNull(),
    config: text('config').notNull().default('{}'),
    budgetUsdDaily: real('budget_usd_daily'),
    level: text('level').notNull().default('top'),
    parentId: text('parent_id'),
    ownerActorId: text('owner_actor_id'),
    placement: text('placement').notNull().default('{"prefer":"any"}'),
    executionProfileId: text('execution_profile_id'),
    status: text('status').notNull().default('active'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    orgNameUnique: uniqueIndex('agents_org_id_name_unique').on(table.orgId, table.name),
  }),
);

export const agentOwnerBackfillStateTable = sqliteTable('agent_owner_backfill_state', {
  orgId: text('org_id').primaryKey(),
  status: text('status').notNull(),
  reason: text('reason'),
  activePeople: integer('active_people').notNull(),
  ownerCandidates: integer('owner_candidates').notNull(),
  updatedAgents: integer('updated_agents').notNull(),
  decidedAt: text('decided_at').notNull(),
});

export const teamBootstrapRunsTable = sqliteTable('team_bootstrap_runs', {
  id: text('id').primaryKey(),
  orgId: text('org_id').notNull(),
  status: text('status').notNull(),
  detail: text('detail'),
  createdAt: text('created_at').notNull(),
  finishedAt: text('finished_at'),
});

export type AgentRow = typeof agentsTable.$inferSelect;
export type AgentInsert = typeof agentsTable.$inferInsert;
export type AgentOwnerBackfillStateRow = typeof agentOwnerBackfillStateTable.$inferSelect;
export type AgentOwnerBackfillStateInsert = typeof agentOwnerBackfillStateTable.$inferInsert;
export type TeamBootstrapRunRow = typeof teamBootstrapRunsTable.$inferSelect;
export type TeamBootstrapRunInsert = typeof teamBootstrapRunsTable.$inferInsert;
