import type { Database } from 'bun:sqlite';
import { addColumns } from './org-migrations.columns.ts';
import { CREATE_NOTIFICATION_DELIVERY_QUEUE_SQL } from './org-sql-approvals-notifications.ts';

export const NOTIFICATION_DELIVERY_V2_MIGRATION_VERSION = '0082_notification_delivery_v2';

const CREATE_ROTATE_TOKEN_INDEX_SQL = `CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_org_rotate_token_unique
  ON push_subscriptions(org_id, rotate_token_hash)
  WHERE rotate_token_hash IS NOT NULL;`;

const CREATE_DELIVERY_QUEUE_DEDUPE_INDEX_SQL = `CREATE UNIQUE INDEX IF NOT EXISTS notification_delivery_queue_dedupe
  ON notification_delivery_queue(org_id, delivery_key, actor_id, channel);`;

const CREATE_DELIVERY_QUEUE_DUE_INDEX_SQL = `CREATE INDEX IF NOT EXISTS notification_delivery_queue_due_idx
  ON notification_delivery_queue(org_id, next_attempt_at);`;

const REBUILD_QUEUE_TABLE_SQL = `CREATE TABLE notification_delivery_queue_v2 (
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
);`;

interface TableColumn {
  name: string;
  notnull: number;
}

interface NotificationPreferenceRow {
  org_id: string;
  actor_id: string;
  enabled_kinds_json: string;
}

export function applyNotificationDeliveryV2Migration(sqlite: Database): void {
  migratePushSubscriptions(sqlite);
  migrateNotificationPreferences(sqlite);
  migrateDeliveryQueue(sqlite);
}

function migrateNotificationPreferences(sqlite: Database): void {
  if (!tableExists(sqlite, 'notification_preferences')) {
    return;
  }
  const rows = sqlite
    .query(
      `SELECT org_id, actor_id, enabled_kinds_json FROM notification_preferences
       WHERE channel = 'web-push'`,
    )
    .all() as NotificationPreferenceRow[];
  const update = sqlite.prepare(
    `UPDATE notification_preferences SET enabled_kinds_json = ?
     WHERE org_id = ? AND actor_id = ? AND channel = 'web-push'`,
  );
  for (const row of rows) {
    const kinds = parseStringArray(row.enabled_kinds_json);
    if (kinds === null || kinds.length === 0 || kinds.includes('approval')) {
      continue;
    }
    update.run(JSON.stringify([...kinds, 'approval']), row.org_id, row.actor_id);
  }
}

function parseStringArray(raw: string): string[] | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === 'string')) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function migratePushSubscriptions(sqlite: Database): void {
  addColumns(sqlite, 'push_subscriptions', [{ name: 'rotate_token_hash', ddl: 'TEXT' }]);
  if (tableExists(sqlite, 'push_subscriptions')) {
    sqlite.exec(CREATE_ROTATE_TOKEN_INDEX_SQL);
  }
}

function migrateDeliveryQueue(sqlite: Database): void {
  if (!tableExists(sqlite, 'notification_delivery_queue')) {
    return;
  }
  const columns = tableColumns(sqlite, 'notification_delivery_queue');
  const hasDeliveryKey = columns.some((column) => column.name === 'delivery_key');
  const notificationId = columns.find((column) => column.name === 'notification_id');
  const needsRebuild =
    !hasDeliveryKey || (notificationId !== undefined && notificationId.notnull === 1);
  if (needsRebuild) {
    if (!hasDeliveryKey && notificationId === undefined) {
      sqlite.exec(CREATE_NOTIFICATION_DELIVERY_QUEUE_SQL);
      return;
    }
    rebuildDeliveryQueue(sqlite, hasDeliveryKey);
  }
  const dedupeSql = indexSql(sqlite, 'notification_delivery_queue_dedupe');
  if (dedupeSql !== null && !dedupeSql.includes('delivery_key')) {
    sqlite.exec('DROP INDEX IF EXISTS notification_delivery_queue_dedupe');
  }
  sqlite.exec(CREATE_DELIVERY_QUEUE_DEDUPE_INDEX_SQL);
  sqlite.exec(CREATE_DELIVERY_QUEUE_DUE_INDEX_SQL);
}

function rebuildDeliveryQueue(sqlite: Database, hasDeliveryKey: boolean): void {
  const deliveryKeySelect = hasDeliveryKey ? 'delivery_key' : `'notification:' || notification_id`;
  sqlite.exec('DROP TABLE IF EXISTS notification_delivery_queue_v2');
  sqlite.exec(REBUILD_QUEUE_TABLE_SQL);
  sqlite.exec(`INSERT INTO notification_delivery_queue_v2 (
  org_id, id, notification_id, delivery_key, actor_id, channel, snapshot_json,
  attempts, next_attempt_at, locked_until, claim_token, last_error, created_at
)
SELECT
  org_id, id, notification_id, ${deliveryKeySelect}, actor_id, channel, snapshot_json,
  attempts, next_attempt_at, locked_until, claim_token, last_error, created_at
FROM notification_delivery_queue`);
  sqlite.exec('DROP TABLE notification_delivery_queue');
  sqlite.exec('ALTER TABLE notification_delivery_queue_v2 RENAME TO notification_delivery_queue');
}

function tableExists(sqlite: Database, table: string): boolean {
  const row = sqlite
    .query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(table);
  return row !== null;
}

function tableColumns(sqlite: Database, table: string): TableColumn[] {
  return sqlite.query(`PRAGMA table_info(${table})`).all() as TableColumn[];
}

function indexSql(sqlite: Database, name: string): string | null {
  const row = sqlite
    .query(`SELECT sql FROM sqlite_master WHERE type = 'index' AND name = ?`)
    .get(name) as { sql: string | null } | null;
  return row?.sql ?? null;
}
