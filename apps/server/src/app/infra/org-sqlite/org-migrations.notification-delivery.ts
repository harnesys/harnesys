import type { Database } from 'bun:sqlite';
import {
  CREATE_NOTIFICATION_DELIVERY_QUEUE_SQL,
  CREATE_NOTIFICATION_PREFERENCES_SQL,
  CREATE_PUSH_SUBSCRIPTIONS_SQL,
} from './org-sql-approvals-notifications.ts';

export const NOTIFICATION_DELIVERY_MIGRATION_VERSION = '0081_notification_delivery';

export function applyNotificationDeliveryMigration(sqlite: Database): void {
  sqlite.exec(CREATE_NOTIFICATION_PREFERENCES_SQL);
  sqlite.exec(CREATE_PUSH_SUBSCRIPTIONS_SQL);
  if (tableExists(sqlite, 'notifications')) {
    sqlite.exec(CREATE_NOTIFICATION_DELIVERY_QUEUE_SQL);
  }
}

function tableExists(sqlite: Database, table: string): boolean {
  const row = sqlite
    .query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(table);
  return row !== null;
}
