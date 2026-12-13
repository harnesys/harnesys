import type { Database } from 'bun:sqlite';
import { addColumns } from './org-migrations.columns.ts';
import { CREATE_RUN_ADMISSION_LEASES_SQL } from './org-sql-run-admission.ts';

export const RUN_CONCURRENCY_MIGRATION_VERSION = '0074_run_concurrency';

export function applyRunConcurrencyMigration(sqlite: Database): void {
  addColumns(sqlite, 'issue_boards', [{ name: 'max_concurrent_runs', ddl: 'INTEGER' }]);
  addColumns(sqlite, 'board_statuses', [{ name: 'max_concurrent_runs', ddl: 'INTEGER' }]);
  addColumns(sqlite, 'llm_providers', [{ name: 'max_concurrent', ddl: 'INTEGER' }]);
  sqlite.exec(CREATE_RUN_ADMISSION_LEASES_SQL);
}
