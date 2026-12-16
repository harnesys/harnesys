import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_NOTIFICATION_DELIVERY_MIGRATION: PostgresMigration = {
  version: '0081_notification_delivery',
  statements: [
    `CREATE TABLE IF NOT EXISTS notification_preferences (
  org_id text NOT NULL,
  actor_id text NOT NULL,
  channel text NOT NULL,
  enabled_kinds_json text NOT NULL DEFAULT '[]',
  config_json text NOT NULL DEFAULT '{}',
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, actor_id, channel),
  CONSTRAINT notification_preferences_actor_fkey
    FOREIGN KEY (org_id, actor_id) REFERENCES actors(org_id, id) ON DELETE CASCADE
)`,
    `CREATE TABLE IF NOT EXISTS push_subscriptions (
  org_id text NOT NULL,
  id text NOT NULL,
  actor_id text NOT NULL,
  endpoint text NOT NULL,
  p256dh text NOT NULL,
  auth text NOT NULL,
  expiration_time integer,
  device_label text,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id),
  CONSTRAINT push_subscriptions_actor_fkey
    FOREIGN KEY (org_id, actor_id) REFERENCES actors(org_id, id) ON DELETE CASCADE
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_org_endpoint_unique
  ON push_subscriptions(org_id, endpoint)`,
    `CREATE INDEX IF NOT EXISTS push_subscriptions_actor_idx
  ON push_subscriptions(org_id, actor_id)`,
    `CREATE TABLE IF NOT EXISTS notification_delivery_queue (
  org_id text NOT NULL,
  id text NOT NULL,
  notification_id text NOT NULL,
  actor_id text NOT NULL,
  channel text NOT NULL,
  snapshot_json text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at text NOT NULL,
  locked_until text,
  claim_token text,
  last_error text,
  created_at text NOT NULL,
  PRIMARY KEY (org_id, id),
  CONSTRAINT notification_delivery_queue_notification_fkey
    FOREIGN KEY (org_id, notification_id)
    REFERENCES notifications(org_id, id) ON DELETE CASCADE,
  CONSTRAINT notification_delivery_queue_actor_fkey
    FOREIGN KEY (org_id, actor_id) REFERENCES actors(org_id, id) ON DELETE CASCADE
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS notification_delivery_queue_dedupe
  ON notification_delivery_queue(org_id, notification_id, channel)`,
    `CREATE INDEX IF NOT EXISTS notification_delivery_queue_due_idx
  ON notification_delivery_queue(org_id, next_attempt_at)`,
  ],
};
