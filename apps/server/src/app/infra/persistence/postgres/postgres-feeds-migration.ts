import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_FEEDS_MIGRATION: PostgresMigration = {
  version: '0098_feeds',
  statements: [
    `CREATE TABLE IF NOT EXISTS feeds (
  org_id text NOT NULL,
  id text NOT NULL,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  icon text NOT NULL DEFAULT 'rss',
  color text,
  visibility text NOT NULL,
  owner_actor_id text,
  rules_json text NOT NULL DEFAULT '{}',
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE TABLE IF NOT EXISTS feed_entries (
  org_id text NOT NULL,
  id text NOT NULL,
  event_type text NOT NULL,
  category text NOT NULL,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  blocks_json text NOT NULL DEFAULT '[]',
  severity text NOT NULL,
  facets_json text NOT NULL DEFAULT '{}',
  refs_json text NOT NULL DEFAULT '{}',
  actor_id text,
  actor_kind text NOT NULL,
  actor_label text NOT NULL,
  target_feed_ids_json text NOT NULL DEFAULT '[]',
  dedupe_key text NOT NULL,
  occurred_at text NOT NULL,
  created_at text NOT NULL,
  PRIMARY KEY (org_id, id),
  UNIQUE (org_id, dedupe_key)
)`,
    `CREATE INDEX IF NOT EXISTS feed_entries_org_occurred_idx
  ON feed_entries(org_id, occurred_at)`,
    `CREATE TABLE IF NOT EXISTS feed_items (
  org_id text NOT NULL,
  feed_id text NOT NULL,
  entry_id text NOT NULL,
  created_at text NOT NULL,
  PRIMARY KEY (org_id, feed_id, entry_id)
)`,
    `CREATE INDEX IF NOT EXISTS feed_items_org_feed_idx
  ON feed_items(org_id, feed_id)`,
    `CREATE TABLE IF NOT EXISTS feed_reads (
  org_id text NOT NULL,
  feed_id text NOT NULL,
  actor_id text NOT NULL,
  last_read_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, feed_id, actor_id)
)`,
    `CREATE TABLE IF NOT EXISTS feed_attachments (
  org_id text NOT NULL,
  id text NOT NULL,
  entry_id text NOT NULL,
  name text NOT NULL,
  media_type text NOT NULL,
  size_bytes integer NOT NULL,
  kind text NOT NULL,
  path text NOT NULL,
  created_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE INDEX IF NOT EXISTS feed_attachments_org_entry_idx
  ON feed_attachments(org_id, entry_id)`,
  ],
};
