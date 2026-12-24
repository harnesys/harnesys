import type { Generated } from 'kysely';

export interface MemoryPinsTable {
  org_id: string;
  agent_name: string;
  key: string;
  text: string;
  source: string;
  updated_at: string;
}

export interface MemoryFactsTable {
  id: string;
  org_id: string;
  agent_name: string;
  scope: string;
  text: string;
  key: string | null;
  thread_id: string | null;
  source: string;
  created_at: string;
  updated_at: string;
  importance: Generated<number>;
  last_accessed_at: string | null;
  access_count: Generated<number>;
  superseded_by: string | null;
  archived_at: string | null;
  promoted_at: Generated<string | null>;
  embedding: Uint8Array | null;
  embedding_model: string | null;
  embed_error: string | null;
}

export interface MemoryConsolidationsTable {
  org_id: string;
  agent_name: string;
  thread_id: string;
  last_run_id: Generated<string>;
  last_seq: Generated<number>;
  updated_at: string;
}

export interface MemoryReflectsTable {
  org_id: string;
  agent_name: string;
  last_reflected_at: string;
}

export interface MemoryPromotionsTable {
  id: string;
  org_id: string;
  agent_name: string;
  fact_id: string;
  status: string;
  instruction_block: string | null;
  created_at: string;
  decided_at: string | null;
  decided_by: string | null;
}

export interface MemoryTracesTable {
  id: string;
  org_id: string;
  agent_name: string;
  fact_id: string;
  text: string;
  importance: number;
  verdict: string;
  probability: number | null;
  threshold: number;
  model: string | null;
  reason: string | null;
  instructions: string | null;
  created_at: string;
}

export interface MemoryRetrievalsTable {
  id: string;
  org_id: string;
  agent_name: string;
  thread_id: string | null;
  run_id: string | null;
  kind: string;
  query_hash: string;
  fact_id: string;
  score: number | null;
  similarity: number | null;
  rank: number;
  shown: number;
  created_at: string;
}

export interface OrgMemorySettingsTable {
  org_id: string;
  embed_model_id: string | null;
  decision_model_id: string | null;
  triage_rubric: string | null;
  last_crawl_at: string | null;
  last_crawl_summary: string | null;
  updated_at: string;
}
