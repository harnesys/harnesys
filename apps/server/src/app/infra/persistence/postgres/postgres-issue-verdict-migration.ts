import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_ISSUE_VERDICT_MIGRATION: PostgresMigration = {
  version: '0073_issue_verdict',
  statements: ['ALTER TABLE issue_executions ADD COLUMN IF NOT EXISTS verdict text'],
};
