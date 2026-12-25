import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_FEEDS_USER_PREFS_MIGRATION: PostgresMigration = {
  version: '0099_feeds_user_prefs',
  statements: [
    `CREATE TABLE IF NOT EXISTS feed_user_prefs (
  org_id text NOT NULL,
  actor_id text NOT NULL,
  hidden_feed_ids_json text NOT NULL DEFAULT '[]',
  order_json text NOT NULL DEFAULT '[]',
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, actor_id)
)`,
  ],
};
