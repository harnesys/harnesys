import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_SOURCES_DEFAULT_MIGRATION: PostgresMigration = {
  version: '0070_sources_default',
  statements: [
    'ALTER TABLE sources ADD COLUMN IF NOT EXISTS is_default integer NOT NULL DEFAULT 0',
    'UPDATE sources SET is_default = 1 WHERE managed = 1 AND is_default = 0',
    `CREATE UNIQUE INDEX IF NOT EXISTS sources_default_unique
  ON sources(org_id) WHERE is_default = 1`,
  ],
};
