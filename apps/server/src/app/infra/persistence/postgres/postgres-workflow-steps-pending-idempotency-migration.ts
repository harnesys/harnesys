import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_WORKFLOW_STEPS_PENDING_IDEMPOTENCY_MIGRATION: PostgresMigration = {
  version: '0092_workflow_steps_pending_idempotency',
  statements: [
    'ALTER TABLE workflow_steps ADD COLUMN IF NOT EXISTS pending_idempotency_key text',
  ],
};
