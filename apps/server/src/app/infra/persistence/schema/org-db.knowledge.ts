import type { Generated } from 'kysely';

export interface KnowledgeRootsTable {
  org_id: string;
  source_id: string;
  path: string;
  enabled: boolean;
}

export interface KnowledgeFilesTable {
  org_id: string;
  source_id: string;
  uri: string;
  status: string;
  skip_reason: string | null;
  mtime_ms: number | null;
  size_bytes: number | null;
  content_hash: string | null;
  chunk_count: Generated<number>;
  last_error: string | null;
  updated_at: string;
}

export interface KnowledgeChunksTable {
  id: string;
  org_id: string;
  source_id: string;
  uri: string;
  title: string | null;
  text: string;
  embedding: Uint8Array | null;
  embed_model: string | null;
  updated_at: string;
  search_vector: Generated<string>;
}

export interface KnowledgeIndexStateTable {
  org_id: string;
  source_id: string;
  status: Generated<string>;
  phase: string | null;
  processed: Generated<number>;
  total: Generated<number>;
  last_error: string | null;
  started_at: string | null;
  finished_at: string | null;
}

export interface KnowledgeSettingsTable {
  org_id: string;
  source_id: string;
  entire_source: Generated<boolean>;
  backend: Generated<string>;
  embed_provider: string | null;
  embed_model: string | null;
  watch_enabled: Generated<boolean>;
  updated_at: string;
}

export interface KnowledgeVectorsTable {
  org_id: string;
  source_id: string;
  chunk_id: string;
  model_ref: string;
  dim: number;
  embedding: string;
  updated_at: string;
}
