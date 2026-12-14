import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_RUN_STARTED_AT_MIGRATION: PostgresMigration = {
  version: '0077_run_started_at',
  statements: ['ALTER TABLE runs ADD COLUMN IF NOT EXISTS started_at text'],
};
