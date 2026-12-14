import type { Database } from 'bun:sqlite';
import { addColumns } from './org-migrations.columns.ts';

export const RUN_STARTED_AT_MIGRATION_VERSION = '0077_run_started_at';

export function applyRunStartedAtMigration(sqlite: Database): void {
  addColumns(sqlite, 'runs', [{ name: 'started_at', ddl: 'TEXT' }]);
}
