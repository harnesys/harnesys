import type { Generated } from 'kysely';

export interface SecretsTable {
  org_id: string;
  key: string;
  ciphertext: Uint8Array;
  iv: Uint8Array;
  tag: Uint8Array;
  key_version: Generated<number>;
  created_at: string;
  updated_at: string;
}

export interface UsageTable {
  id: string;
  org_id: string;
  ts: string;
  project_id: string | null;
  agent_id: string | null;
  run_id: string;
  model: string;
  model_id: string | null;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number | null;
  cache_write_tokens: number | null;
  reasoning_tokens: number | null;
  images: number | null;
  cost_usd: Generated<number>;
  pricing_source: Generated<string>;
}

export interface BudgetMarksTable {
  org_id: string;
  entity_id: string;
  scope: string;
  percent: number;
  marked_at: string;
}

export interface PriceOverridesTable {
  org_id: string;
  model_id: string;
  input_per_1m: number;
  output_per_1m: number;
}

export interface NotificationsTable {
  id: string;
  org_id: string;
  channel: string;
  title: string;
  text: string;
  fields_json: Generated<string>;
  read_at: string | null;
  created_at: string;
  source_instance_id: string | null;
  recipient_actor_id: string | null;
  kind: Generated<string>;
  source_kind: string | null;
  source_id: string | null;
  dedupe_key: string | null;
  delivered_at: string | null;
}
