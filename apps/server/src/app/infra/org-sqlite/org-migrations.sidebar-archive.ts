import type { Database } from 'bun:sqlite';
import { addColumns } from './org-migrations.columns.ts';
import type { ColumnInfo } from './org-sql-usage.ts';

export const SIDEBAR_ARCHIVE_MIGRATION_VERSION = '0093_sidebar_archive';

const SIDEBAR_ARCHIVE_COLUMNS: ReadonlyArray<{ table: string; column: string }> = [
  { table: 'dashboards', column: 'archived_at' },
  { table: 'workflow_definitions', column: 'archived_at' },
  { table: 'workflow_runs', column: 'archived_at' },
  { table: 'notifications', column: 'archived_at' },
  { table: 'approvals', column: 'archived_at' },
];

export function applySidebarArchiveMigration(sqlite: Database): void {
  for (const { table, column } of SIDEBAR_ARCHIVE_COLUMNS) {
    addColumns(sqlite, table, [{ name: column, ddl: 'TEXT' }]);
  }
}

export function migrateSidebarArchiveColumns(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
): void {
  if (!all) {
    return;
  }
  for (const { table, column } of SIDEBAR_ARCHIVE_COLUMNS) {
    const columns = all(`PRAGMA table_info(${table})`);
    if (columns.length === 0 || columns.some((entry) => entry.name === column)) {
      continue;
    }
    exec(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT`);
  }
}
