import type { Database } from 'bun:sqlite';
import { addColumns } from './org-migrations.columns.ts';

export const ISSUE_VERDICT_MIGRATION_VERSION = '0073_issue_verdict';

export function applyIssueVerdictMigration(sqlite: Database): void {
  addColumns(sqlite, 'issue_executions', [{ name: 'verdict', ddl: 'TEXT' }]);
}
