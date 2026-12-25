import type { Database } from 'bun:sqlite';

export const FEEDS_USER_PREFS_MIGRATION_VERSION = '0099_feeds_user_prefs';

export const CREATE_FEEDS_USER_PREFS_SQL = `
CREATE TABLE IF NOT EXISTS feed_user_prefs (
  org_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  hidden_feed_ids_json TEXT NOT NULL DEFAULT '[]',
  order_json TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (org_id, actor_id)
);
`;

export function applyFeedsUserPrefsMigration(sqlite: Database): void {
  sqlite.exec(CREATE_FEEDS_USER_PREFS_SQL);
}
