import type { Database } from 'bun:sqlite';

export const FEEDS_MIGRATION_VERSION = '0098_feeds';

export const CREATE_FEEDS_SQL = `
CREATE TABLE IF NOT EXISTS feeds (
  org_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT 'rss',
  color TEXT,
  visibility TEXT NOT NULL,
  owner_actor_id TEXT,
  rules_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (org_id, id)
);

CREATE TABLE IF NOT EXISTS feed_entries (
  org_id TEXT NOT NULL,
  id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  blocks_json TEXT NOT NULL DEFAULT '[]',
  severity TEXT NOT NULL,
  facets_json TEXT NOT NULL DEFAULT '{}',
  refs_json TEXT NOT NULL DEFAULT '{}',
  actor_id TEXT,
  actor_kind TEXT NOT NULL,
  actor_label TEXT NOT NULL,
  target_feed_ids_json TEXT NOT NULL DEFAULT '[]',
  dedupe_key TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (org_id, id),
  UNIQUE (org_id, dedupe_key)
);
CREATE INDEX IF NOT EXISTS feed_entries_org_occurred_idx
  ON feed_entries(org_id, occurred_at);

CREATE TABLE IF NOT EXISTS feed_items (
  org_id TEXT NOT NULL,
  feed_id TEXT NOT NULL,
  entry_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (org_id, feed_id, entry_id)
);
CREATE INDEX IF NOT EXISTS feed_items_org_feed_idx
  ON feed_items(org_id, feed_id);

CREATE TABLE IF NOT EXISTS feed_reads (
  org_id TEXT NOT NULL,
  feed_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  last_read_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (org_id, feed_id, actor_id)
);

CREATE TABLE IF NOT EXISTS feed_attachments (
  org_id TEXT NOT NULL,
  id TEXT NOT NULL,
  entry_id TEXT NOT NULL,
  name TEXT NOT NULL,
  media_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  kind TEXT NOT NULL,
  path TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (org_id, id)
);
CREATE INDEX IF NOT EXISTS feed_attachments_org_entry_idx
  ON feed_attachments(org_id, entry_id);
`;

export function applyFeedsMigration(sqlite: Database): void {
  sqlite.exec(CREATE_FEEDS_SQL);
}
