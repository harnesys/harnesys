import type { Database } from 'bun:sqlite';
import { addColumns } from './org-migrations.columns.ts';

export const WORKFLOW_STEPS_PENDING_IDEMPOTENCY_MIGRATION_VERSION =
  '0092_workflow_steps_pending_idempotency';

export function applyWorkflowStepsPendingIdempotencyMigration(sqlite: Database): void {
  addColumns(sqlite, 'workflow_steps', [{ name: 'pending_idempotency_key', ddl: 'TEXT' }]);
}
