import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_RUN_TRIGGER_INSTANCE_MIGRATION: PostgresMigration = {
  version: '0105_run_trigger_instance',
  statements: ['ALTER TABLE runs ADD COLUMN IF NOT EXISTS trigger_instance_id text'],
};
