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
  thread_id: string | null;
  project_id: string | null;
  user_id: string | null;
  agent_id: string | null;
  run_id: string | null;
  model: string;
  model_id: string | null;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number | null;
  cache_write_tokens: number | null;
  reasoning_tokens: number | null;
  images: number | null;
  duration_ms: number | null;
  kind: Generated<string>;
  purpose: Generated<string>;
  status: Generated<string>;
  cost_usd: Generated<number>;
  pricing_source: Generated<string>;
  provider_cost_usd: number | null;
  input_price_per_1m: number | null;
  output_price_per_1m: number | null;
  cache_read_price_per_1m: number | null;
  cache_write_price_per_1m: number | null;
  image_price_usd: number | null;
  request_price_usd: number | null;
  idempotency_key: string | null;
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
  archived_at: string | null;
}

export interface NotificationPreferencesTable {
  org_id: string;
  actor_id: string;
  channel: string;
  enabled_kinds_json: Generated<string>;
  config_json: Generated<string>;
  updated_at: string;
}

export interface PushSubscriptionsTable {
  org_id: string;
  id: string;
  actor_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  expiration_time: number | null;
  device_label: string | null;
  created_at: string;
  updated_at: string;
  rotate_token_hash: string | null;
}

export interface NotificationDeliveryQueueTable {
  org_id: string;
  id: string;
  notification_id: string | null;
  delivery_key: string;
  actor_id: string;
  channel: string;
  snapshot_json: string;
  attempts: Generated<number>;
  next_attempt_at: string;
  locked_until: string | null;
  claim_token: string | null;
  last_error: string | null;
  created_at: string;
}

export interface NotificationTables {
  notification_preferences: NotificationPreferencesTable;
  push_subscriptions: PushSubscriptionsTable;
  notification_delivery_queue: NotificationDeliveryQueueTable;
}
