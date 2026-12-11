export const CREATE_KNOWLEDGE_SQL = `
CREATE TABLE IF NOT EXISTS knowledge_chunks (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  uri TEXT NOT NULL,
  title TEXT,
  text TEXT NOT NULL,
  embedding BLOB,
  embed_model TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS knowledge_chunks_source_idx
  ON knowledge_chunks(source_id);
CREATE INDEX IF NOT EXISTS knowledge_chunks_source_uri_idx
  ON knowledge_chunks(source_id, uri);
CREATE UNIQUE INDEX IF NOT EXISTS knowledge_chunks_org_id_uq
  ON knowledge_chunks(org_id, id);

CREATE TABLE IF NOT EXISTS knowledge_roots (
  org_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  path TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (source_id, path)
);
CREATE UNIQUE INDEX IF NOT EXISTS knowledge_roots_org_source_path_uq
  ON knowledge_roots(org_id, source_id, path);

CREATE TABLE IF NOT EXISTS knowledge_settings (
  org_id TEXT NOT NULL,
  source_id TEXT PRIMARY KEY NOT NULL,
  entire_source INTEGER NOT NULL DEFAULT 0,
  backend TEXT NOT NULL DEFAULT 'fts',
  embed_provider TEXT,
  embed_model TEXT,
  watch_enabled INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  CHECK(backend IN ('fts', 'vector'))
);
CREATE UNIQUE INDEX IF NOT EXISTS knowledge_settings_org_source_uq
  ON knowledge_settings(org_id, source_id);

CREATE TABLE IF NOT EXISTS knowledge_files (
  org_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  uri TEXT NOT NULL,
  status TEXT NOT NULL,
  skip_reason TEXT,
  mtime_ms INTEGER,
  size_bytes INTEGER,
  content_hash TEXT,
  chunk_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (source_id, uri),
  CHECK(status IN ('pending', 'indexed', 'skipped', 'error'))
);
CREATE INDEX IF NOT EXISTS knowledge_files_source_status_idx
  ON knowledge_files(source_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS knowledge_files_org_source_uri_uq
  ON knowledge_files(org_id, source_id, uri);

CREATE TABLE IF NOT EXISTS knowledge_index_state (
  org_id TEXT NOT NULL,
  source_id TEXT PRIMARY KEY NOT NULL,
  status TEXT NOT NULL DEFAULT 'idle',
  phase TEXT,
  processed INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  started_at TEXT,
  finished_at TEXT,
  CHECK(status IN ('idle', 'running', 'error'))
);
CREATE UNIQUE INDEX IF NOT EXISTS knowledge_index_state_org_source_uq
  ON knowledge_index_state(org_id, source_id);
`;

export const CREATE_KNOWLEDGE_FTS_SQL = [
  `CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_chunks_fts USING fts5(
    title,
    text,
    content='knowledge_chunks',
    content_rowid='rowid'
  );`,
  `CREATE TRIGGER IF NOT EXISTS knowledge_chunks_ai AFTER INSERT ON knowledge_chunks BEGIN
    INSERT INTO knowledge_chunks_fts(rowid, title, text)
      VALUES (new.rowid, new.title, new.text);
  END;`,
  `CREATE TRIGGER IF NOT EXISTS knowledge_chunks_ad AFTER DELETE ON knowledge_chunks BEGIN
    INSERT INTO knowledge_chunks_fts(knowledge_chunks_fts, rowid, title, text)
      VALUES('delete', old.rowid, old.title, old.text);
  END;`,
  `CREATE TRIGGER IF NOT EXISTS knowledge_chunks_au AFTER UPDATE ON knowledge_chunks BEGIN
    INSERT INTO knowledge_chunks_fts(knowledge_chunks_fts, rowid, title, text)
      VALUES('delete', old.rowid, old.title, old.text);
    INSERT INTO knowledge_chunks_fts(rowid, title, text)
      VALUES (new.rowid, new.title, new.text);
  END;`,
] as const;

export function ensureKnowledgeFts(exec: (sql: string) => void): void {
  for (const statement of CREATE_KNOWLEDGE_FTS_SQL) {
    try {
      exec(statement);
    } catch {
      // FTS/triggers may already exist from a partial bootstrap
    }
  }
}
