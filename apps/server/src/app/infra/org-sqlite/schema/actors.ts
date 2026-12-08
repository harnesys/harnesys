import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const actorsTable = sqliteTable(
  'actors',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    kind: text('kind').notNull(),
    refId: text('ref_id').notNull(),
    displayName: text('display_name').notNull(),
    handle: text('handle'),
    avatar: text('avatar'),
    color: text('color'),
    status: text('status').notNull().default('active'),
    listed: integer('listed', { mode: 'boolean' }).notNull().default(true),
    lastSeenAt: text('last_seen_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    orgKindRefUnique: uniqueIndex('actors_org_kind_ref_unique').on(
      table.orgId,
      table.kind,
      table.refId,
    ),
    orgKindStatusIdx: index('actors_org_kind_status_idx').on(table.orgId, table.kind, table.status),
    orgDisplayIdx: index('actors_org_display_idx').on(table.orgId, table.displayName),
  }),
);

export type ActorRow = typeof actorsTable.$inferSelect;
export type ActorInsert = typeof actorsTable.$inferInsert;
