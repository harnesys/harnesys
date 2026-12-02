import type { PostgresMigration } from './postgres-migration-runner.ts';

const ORG_KNOWLEDGE_MIGRATION: PostgresMigration = {
  version: '0035_knowledge',
  statements: [
    `CREATE TABLE IF NOT EXISTS knowledge_roots (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  source_id text NOT NULL,
  path text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  PRIMARY KEY (org_id, source_id, path)
)`,
    `CREATE INDEX IF NOT EXISTS knowledge_roots_org_source
  ON knowledge_roots(org_id, source_id)`,
    `CREATE TABLE IF NOT EXISTS knowledge_files (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  source_id text NOT NULL,
  uri text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'indexed', 'skipped', 'error')),
  skip_reason text,
  mtime_ms bigint,
  size_bytes bigint,
  content_hash text,
  chunk_count integer NOT NULL DEFAULT 0,
  last_error text,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, source_id, uri)
)`,
    `CREATE INDEX IF NOT EXISTS knowledge_files_org_source_status
  ON knowledge_files(org_id, source_id, status)`,
    `CREATE TABLE IF NOT EXISTS knowledge_chunks (
  id text PRIMARY KEY,
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  source_id text NOT NULL,
  uri text NOT NULL,
  title text,
  text text NOT NULL,
  embedding bytea,
  embed_model text,
  updated_at text NOT NULL
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS knowledge_chunks_org_id_unique
  ON knowledge_chunks(org_id, id)`,
    `CREATE INDEX IF NOT EXISTS knowledge_chunks_org_source
  ON knowledge_chunks(org_id, source_id)`,
    `CREATE INDEX IF NOT EXISTS knowledge_chunks_org_source_uri
  ON knowledge_chunks(org_id, source_id, uri)`,
    `CREATE TABLE IF NOT EXISTS knowledge_index_state (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  source_id text NOT NULL,
  status text NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'running', 'error')),
  phase text,
  processed integer NOT NULL DEFAULT 0,
  total integer NOT NULL DEFAULT 0,
  last_error text,
  started_at text,
  finished_at text,
  PRIMARY KEY (org_id, source_id)
)`,
    `CREATE TABLE IF NOT EXISTS knowledge_settings (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  source_id text NOT NULL,
  entire_source boolean NOT NULL DEFAULT false,
  backend text NOT NULL DEFAULT 'fts' CHECK (backend IN ('fts', 'vector')),
  embed_provider text,
  embed_model text,
  watch_enabled boolean NOT NULL DEFAULT false,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, source_id)
)`,
  ],
};

const ORG_KNOWLEDGE_SEARCH_MIGRATION: PostgresMigration = {
  version: '0036_knowledge_search',
  statements: [
    `ALTER TABLE knowledge_chunks
  ADD COLUMN IF NOT EXISTS search_vector tsvector
  GENERATED ALWAYS AS (to_tsvector('simple', coalesce(title, '') || ' ' || text)) STORED`,
    `CREATE INDEX IF NOT EXISTS knowledge_chunks_search_gin
  ON knowledge_chunks USING GIN(search_vector)`,
  ],
};

const ORG_KNOWLEDGE_VECTORS_MIGRATION: PostgresMigration = {
  version: '0037_knowledge_vectors',
  statements: [
    'CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public',
    `CREATE TABLE IF NOT EXISTS knowledge_vectors (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  source_id text NOT NULL,
  chunk_id text NOT NULL,
  model_ref text NOT NULL,
  dim integer NOT NULL,
  embedding public.vector NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, chunk_id),
  FOREIGN KEY (org_id, chunk_id) REFERENCES knowledge_chunks(org_id, id) ON DELETE CASCADE
)`,
    `CREATE INDEX IF NOT EXISTS knowledge_vectors_org_source_model
  ON knowledge_vectors(org_id, source_id, model_ref)`,
  ],
};

export const ORG_KNOWLEDGE_MIGRATIONS: readonly PostgresMigration[] = [
  ORG_KNOWLEDGE_MIGRATION,
  ORG_KNOWLEDGE_SEARCH_MIGRATION,
  ORG_KNOWLEDGE_VECTORS_MIGRATION,
];
