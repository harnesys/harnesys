import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const hostConnectionsTable = sqliteTable(
  'host_connections',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    transport: text('transport').notNull(),
    configJson: text('config_json').notNull(),
    hostKeysJson: text('host_keys_json').notNull().default('[]'),
    nodeId: text('node_id'),
    fleetJson: text('fleet_json'),
    factsJson: text('facts_json'),
    statusJson: text('status_json').notNull().default('{"state":"idle"}'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    orgNameUnique: uniqueIndex('host_connections_org_name').on(table.orgId, table.name),
  }),
);

export const hostJobsTable = sqliteTable(
  'host_jobs',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    hostId: text('host_id').notNull(),
    kind: text('kind').notNull(),
    state: text('state').notNull(),
    stepsJson: text('steps_json').notNull().default('[]'),
    logText: text('log_text').notNull().default(''),
    seq: integer('seq').notNull().default(0),
    error: text('error'),
    startedAt: text('started_at').notNull(),
    finishedAt: text('finished_at'),
  },
  (table) => ({
    orgIdx: index('host_jobs_org_idx').on(table.orgId, table.startedAt),
    hostIdx: index('host_jobs_host_idx').on(table.hostId, table.startedAt),
  }),
);

export type HostConnectionRow = typeof hostConnectionsTable.$inferSelect;
export type HostConnectionInsertRow = typeof hostConnectionsTable.$inferInsert;
export type HostJobRow = typeof hostJobsTable.$inferSelect;
export type HostJobInsertRow = typeof hostJobsTable.$inferInsert;
