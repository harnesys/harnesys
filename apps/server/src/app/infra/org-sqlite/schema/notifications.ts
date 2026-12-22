import { sql } from 'drizzle-orm';
import {
  type AnySQLiteColumn,
  index,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { actorsTable } from './actors.ts';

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
    recipientActorId: text('recipient_actor_id').references((): AnySQLiteColumn => actorsTable.id, {
      onDelete: 'cascade',
    }),
    kind: text('kind').notNull().default('system'),
    sourceKind: text('source_kind'),
    sourceId: text('source_id'),
    dedupeKey: text('dedupe_key'),
    deliveredAt: text('delivered_at'),
    archivedAt: text('archived_at'),
  },
  (table) => ({
    orgIdx: index('notifications_org_idx').on(table.orgId, table.createdAt),
    recipientIdx: index('notifications_recipient_idx').on(
      table.orgId,
      table.recipientActorId,
      table.createdAt,
    ),
    unreadIdx: index('notifications_unread_idx')
      .on(table.orgId, table.recipientActorId)
      .where(sql`read_at IS NULL`),
    dedupeIdx: uniqueIndex('notifications_dedupe')
      .on(table.orgId, table.recipientActorId, table.dedupeKey)
      .where(sql`dedupe_key IS NOT NULL`),
  }),
);

export type NotificationRow = typeof notificationsTable.$inferSelect;
export type NotificationInsert = typeof notificationsTable.$inferInsert;
