import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_MODEL_CONCURRENCY_OWNER_MIGRATION: PostgresMigration = {
  version: '0076_model_concurrency_leases_owner',
  statements: [
    `ALTER TABLE model_concurrency_leases
  ADD COLUMN IF NOT EXISTS owner_id text NOT NULL DEFAULT ''`,
  ],
};
