import type { PostgresMigration } from './postgres-migration-runner.ts';

const USAGE_ANALYTICS_MIGRATION: PostgresMigration = {
  version: '0062_usage_analytics',
  statements: [
    'ALTER TABLE usage ADD COLUMN IF NOT EXISTS thread_id text',
    'ALTER TABLE usage ADD COLUMN IF NOT EXISTS user_id text',
    'ALTER TABLE usage ADD COLUMN IF NOT EXISTS duration_ms integer',
    "ALTER TABLE usage ADD COLUMN IF NOT EXISTS request_kind text NOT NULL DEFAULT 'chat'",
    'ALTER TABLE usage ADD COLUMN IF NOT EXISTS provider_cost_usd double precision',
    'ALTER TABLE usage ADD COLUMN IF NOT EXISTS input_price_per_1m double precision',
    'ALTER TABLE usage ADD COLUMN IF NOT EXISTS output_price_per_1m double precision',
    'ALTER TABLE usage ADD COLUMN IF NOT EXISTS cache_read_price_per_1m double precision',
    'ALTER TABLE usage ADD COLUMN IF NOT EXISTS cache_write_price_per_1m double precision',
    'ALTER TABLE usage ADD COLUMN IF NOT EXISTS image_price_usd double precision',
    'ALTER TABLE usage ADD COLUMN IF NOT EXISTS request_price_usd double precision',
    'ALTER TABLE usage ADD COLUMN IF NOT EXISTS idempotency_key text',
    'CREATE INDEX IF NOT EXISTS usage_org_ts_idx ON usage(org_id, ts)',
    'CREATE INDEX IF NOT EXISTS usage_org_agent_ts_idx ON usage(org_id, agent_id, ts)',
    'CREATE INDEX IF NOT EXISTS usage_org_model_ts_idx ON usage(org_id, model, ts)',
    'CREATE INDEX IF NOT EXISTS usage_org_thread_ts_idx ON usage(org_id, thread_id, ts)',
    'CREATE UNIQUE INDEX IF NOT EXISTS usage_idempotency_idx ON usage(org_id, idempotency_key)',
  ],
};

export const ORG_USAGE_MIGRATIONS: readonly PostgresMigration[] = [USAGE_ANALYTICS_MIGRATION];
