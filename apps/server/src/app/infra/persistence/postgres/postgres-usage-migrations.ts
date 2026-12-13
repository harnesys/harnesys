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

const USAGE_LEDGER_MIGRATION: PostgresMigration = {
  version: '0076_usage_ledger',
  statements: [
    "ALTER TABLE usage ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'chat'",
    "ALTER TABLE usage ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'run.chat'",
    "ALTER TABLE usage ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'ok'",
    'ALTER TABLE usage ALTER COLUMN run_id DROP NOT NULL',
    `UPDATE usage SET kind = 'chat', purpose = CASE
       WHEN request_kind = 'memory' THEN 'memory.consolidate'
       WHEN request_kind = 'compact' THEN 'run.compact'
       ELSE 'run.chat' END,
       status = 'ok'`,
    'ALTER TABLE usage DROP COLUMN IF EXISTS request_kind',
    'CREATE INDEX IF NOT EXISTS usage_purpose_ts_idx ON usage(purpose, ts)',
  ],
};

export const ORG_USAGE_MIGRATIONS: readonly PostgresMigration[] = [
  USAGE_ANALYTICS_MIGRATION,
  USAGE_LEDGER_MIGRATION,
];
