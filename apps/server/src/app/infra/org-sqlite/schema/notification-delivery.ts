import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { actorsTable } from './actors.ts';
import { notificationsTable } from './notifications.ts';

export const notificationPreferencesTable = sqliteTable(
  'notification_preferences',
  {
    orgId: text('org_id').notNull(),
    actorId: text('actor_id')
      .notNull()
      .references(() => actorsTable.id, { onDelete: 'cascade' }),
    channel: text('channel').notNull(),
    enabledKindsJson: text('enabled_kinds_json').notNull().default('[]'),
    configJson: text('config_json').notNull().default('{}'),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.orgId, table.actorId, table.channel] }),
  }),
);

export const pushSubscriptionsTable = sqliteTable(
  'push_subscriptions',
  {
    orgId: text('org_id').notNull(),
    id: text('id').notNull(),
    actorId: text('actor_id')
      .notNull()
      .references(() => actorsTable.id, { onDelete: 'cascade' }),
    endpoint: text('endpoint').notNull(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    expirationTime: integer('expiration_time'),
    deviceLabel: text('device_label'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    rotateTokenHash: text('rotate_token_hash'),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.orgId, table.id] }),
    orgEndpointUnique: uniqueIndex('push_subscriptions_org_endpoint_unique').on(
      table.orgId,
      table.endpoint,
    ),
    orgRotateTokenUnique: uniqueIndex('push_subscriptions_org_rotate_token_unique')
      .on(table.orgId, table.rotateTokenHash)
      .where(sql`${table.rotateTokenHash} IS NOT NULL`),
    actorIdx: index('push_subscriptions_actor_idx').on(table.orgId, table.actorId),
  }),
);

export const notificationDeliveryQueueTable = sqliteTable(
  'notification_delivery_queue',
  {
    orgId: text('org_id').notNull(),
    id: text('id').notNull(),
    notificationId: text('notification_id').references(() => notificationsTable.id, {
      onDelete: 'cascade',
    }),
    deliveryKey: text('delivery_key').notNull(),
    actorId: text('actor_id')
      .notNull()
      .references(() => actorsTable.id, { onDelete: 'cascade' }),
    channel: text('channel').notNull(),
    snapshotJson: text('snapshot_json').notNull(),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: text('next_attempt_at').notNull(),
    lockedUntil: text('locked_until'),
    claimToken: text('claim_token'),
    lastError: text('last_error'),
    createdAt: text('created_at').notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.orgId, table.id] }),
    dedupe: uniqueIndex('notification_delivery_queue_dedupe').on(
      table.orgId,
      table.deliveryKey,
      table.actorId,
      table.channel,
    ),
    dueIdx: index('notification_delivery_queue_due_idx').on(table.orgId, table.nextAttemptAt),
  }),
);

export type NotificationPreferenceRow = typeof notificationPreferencesTable.$inferSelect;
export type NotificationPreferenceInsert = typeof notificationPreferencesTable.$inferInsert;
export type PushSubscriptionRow = typeof pushSubscriptionsTable.$inferSelect;
export type PushSubscriptionInsert = typeof pushSubscriptionsTable.$inferInsert;
export type NotificationDeliveryQueueRow = typeof notificationDeliveryQueueTable.$inferSelect;
export type NotificationDeliveryQueueInsert = typeof notificationDeliveryQueueTable.$inferInsert;
