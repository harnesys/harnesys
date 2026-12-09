import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_RUN_STOP_REASON_MIGRATION: PostgresMigration = {
  version: '0066_run_stop_reason',
  statements: ['ALTER TABLE runs ADD COLUMN IF NOT EXISTS stop_reason text'],
};
