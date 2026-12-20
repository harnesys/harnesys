import type { Database } from 'bun:sqlite';
import { CREATE_WORKFLOWS_SQL } from './org-sql-workflows.ts';

export const WORKFLOWS_MIGRATION_VERSION = '0091_workflows';

export function applyWorkflowsMigration(sqlite: Database): void {
  sqlite.exec(CREATE_WORKFLOWS_SQL);
}
