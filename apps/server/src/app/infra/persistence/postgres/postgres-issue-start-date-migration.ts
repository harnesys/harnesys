import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_ISSUE_START_DATE_MIGRATION: PostgresMigration = {
  version: '0071_issue_start_date',
  statements: ['ALTER TABLE issues ADD COLUMN IF NOT EXISTS start_date text'],
};
