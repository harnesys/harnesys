import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_PROVIDER_RATE_LIMITS_MIGRATION: PostgresMigration = {
  version: '0080_provider_rate_limits',
  statements: [
    `ALTER TABLE llm_providers ADD COLUMN IF NOT EXISTS rate_limits text NOT NULL DEFAULT '{}'`,
  ],
};
