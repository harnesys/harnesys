import { index, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const notificationsTable = sqliteTable(
  'notifications',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id').notNull(),
    channel: text('channel').notNull(),
    title: text('title').notNull(),
    text: text('text').notNull(),
    fieldsJson: text('fields_json').notNull().default('[]'),
    readAt: text('read_at'),
    createdAt: text('created_at').notNull(),
    sourceInstanceId: text('source_instance_id'),
  },
  (table) => ({
    orgIdx: index('notifications_org_idx').on(table.orgId, table.createdAt),
  }),
);

export type NotificationRow = typeof notificationsTable.$inferSelect;
export type NotificationInsert = typeof notificationsTable.$inferInsert;
