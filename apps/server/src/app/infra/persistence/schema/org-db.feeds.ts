export interface FeedsTable {
  org_id: string;
  id: string;
  name: string;
  description: string;
  icon: string;
  color: string | null;
  visibility: string;
  owner_actor_id: string | null;
  rules_json: string;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}

export interface FeedEntriesTable {
  org_id: string;
  id: string;
  event_type: string;
  category: string;
  title: string;
  body: string;
  blocks_json: string;
  severity: string;
  facets_json: string;
  refs_json: string;
  actor_id: string | null;
  actor_kind: string;
  actor_label: string;
  target_feed_ids_json: string;
  dedupe_key: string;
  occurred_at: string;
  created_at: string;
}

export interface FeedItemsTable {
  org_id: string;
  feed_id: string;
  entry_id: string;
  created_at: string;
}

export interface FeedReadsTable {
  org_id: string;
  feed_id: string;
  actor_id: string;
  last_read_at: string;
  updated_at: string;
}

export interface FeedAttachmentsTable {
  org_id: string;
  id: string;
  entry_id: string;
  name: string;
  media_type: string;
  size_bytes: number;
  kind: string;
  path: string;
  created_at: string;
}

export interface FeedUserPrefsTable {
  org_id: string;
  actor_id: string;
  hidden_feed_ids_json: string;
  order_json: string;
  updated_at: string;
}

export interface FeedTables {
  feeds: FeedsTable;
  feed_entries: FeedEntriesTable;
  feed_items: FeedItemsTable;
  feed_reads: FeedReadsTable;
  feed_attachments: FeedAttachmentsTable;
  feed_user_prefs: FeedUserPrefsTable;
}

declare module './org-db.ts' {
  interface OrgDB extends FeedTables {}
}
