import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_MODEL_CONCURRENCY_MIGRATION: PostgresMigration = {
  version: '0075_model_concurrency_leases',
  statements: [
    `CREATE TABLE IF NOT EXISTS model_concurrency_leases (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  owner_id text NOT NULL DEFAULT '',
  lease_id text NOT NULL,
  provider_key text NOT NULL,
  model_key text NOT NULL,
  expires_at text NOT NULL,
  PRIMARY KEY (org_id, lease_id)
)`,
    `CREATE INDEX IF NOT EXISTS model_concurrency_leases_org_expires_idx
  ON model_concurrency_leases(org_id, expires_at)`,
    `CREATE INDEX IF NOT EXISTS model_concurrency_leases_org_provider_idx
  ON model_concurrency_leases(org_id, provider_key)`,
    `CREATE INDEX IF NOT EXISTS model_concurrency_leases_org_model_idx
  ON model_concurrency_leases(org_id, model_key)`,
  ],
};
