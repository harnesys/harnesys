import type { ColumnInfo } from './org-sql-usage.ts';

export const CREATE_NOTIFICATION_PREFERENCES_SQL = `
CREATE TABLE IF NOT EXISTS notification_preferences (
  org_id TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  enabled_kinds_json TEXT NOT NULL DEFAULT '[]',
  config_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (org_id, actor_id, channel)
);
`;

export const CREATE_PUSH_SUBSCRIPTIONS_SQL = `
CREATE TABLE IF NOT EXISTS push_subscriptions (
  org_id TEXT NOT NULL,
  id TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  expiration_time INTEGER,
  device_label TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  rotate_token_hash TEXT,
  PRIMARY KEY (org_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_org_endpoint_unique
  ON push_subscriptions(org_id, endpoint);
CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_org_rotate_token_unique
  ON push_subscriptions(org_id, rotate_token_hash)
  WHERE rotate_token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS push_subscriptions_actor_idx
  ON push_subscriptions(org_id, actor_id);
`;

export const CREATE_NOTIFICATION_DELIVERY_QUEUE_SQL = `
CREATE TABLE IF NOT EXISTS notification_delivery_queue (
  org_id TEXT NOT NULL,
  id TEXT NOT NULL,
  notification_id TEXT REFERENCES notifications(id) ON DELETE CASCADE,
  delivery_key TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT NOT NULL,
  locked_until TEXT,
  claim_token TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (org_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS notification_delivery_queue_dedupe
  ON notification_delivery_queue(org_id, delivery_key, actor_id, channel);
CREATE INDEX IF NOT EXISTS notification_delivery_queue_due_idx
  ON notification_delivery_queue(org_id, next_attempt_at);
`;

export const CREATE_APPROVALS_SQL = `
CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT '',
  run_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  thread_id TEXT,
  interrupt_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  question TEXT NOT NULL,
  options TEXT NOT NULL,
  context TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending',
  decided_by TEXT,
  decided_at TEXT,
  decision_seq INTEGER NOT NULL DEFAULT 0,
  resume_state TEXT NOT NULL DEFAULT 'pending',
  target_actor_id TEXT REFERENCES actors(id) ON DELETE SET NULL,
  decided_by_actor_id TEXT REFERENCES actors(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  archived_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS approvals_run_interrupt
  ON approvals(org_id, run_id, interrupt_id)
  WHERE status <> 'superseded';
CREATE INDEX IF NOT EXISTS approvals_status ON approvals(org_id, status);
`;

export const CREATE_NOTIFICATIONS_SQL = `
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  title TEXT NOT NULL,
  text TEXT NOT NULL,
  fields_json TEXT NOT NULL DEFAULT '[]',
  read_at TEXT,
  created_at TEXT NOT NULL,
  source_instance_id TEXT,
  recipient_actor_id TEXT REFERENCES actors(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'system',
  source_kind TEXT,
  source_id TEXT,
  dedupe_key TEXT,
  delivered_at TEXT,
  archived_at TEXT
);
CREATE INDEX IF NOT EXISTS notifications_org_idx ON notifications(org_id, created_at);
`;

export function ensureNotificationDeliverySchema(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
): void {
  exec(CREATE_NOTIFICATION_PREFERENCES_SQL);
  if (!all || all('PRAGMA table_info(push_subscriptions)').length === 0) {
    exec(CREATE_PUSH_SUBSCRIPTIONS_SQL);
  }
  if (!all || all('PRAGMA table_info(notification_delivery_queue)').length === 0) {
    exec(CREATE_NOTIFICATION_DELIVERY_QUEUE_SQL);
  }
}

export function migrateApprovalsTable(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
): void {
  const columns = all(`PRAGMA table_info(approvals)`);
  if (columns.length === 0) {
    return;
  }
  if (!columns.some((column) => column.name === 'ttl_at')) {
    return;
  }
  exec('DROP INDEX IF EXISTS approvals_status_ttl;');
  exec('ALTER TABLE approvals DROP COLUMN ttl_at;');
}

export function migrateApprovalsResumeStateColumn(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
): void {
  const columns = all('PRAGMA table_info(approvals)');
  if (columns.length === 0 || columns.some((column) => column.name === 'resume_state')) {
    return;
  }
  exec(`ALTER TABLE approvals ADD COLUMN resume_state TEXT NOT NULL DEFAULT 'pending'`);
  exec(`UPDATE approvals SET resume_state = 'applied' WHERE status <> 'pending'`);
}
