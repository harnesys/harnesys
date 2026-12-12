import type { Database } from 'bun:sqlite';

export const ISSUE_START_DATE_MIGRATION_VERSION = '0071_issue_start_date';

interface ColumnRow {
  name: string;
}

export function applyIssueStartDateMigration(sqlite: Database): void {
  const columns = sqlite.query('PRAGMA table_info(issues)').all() as ColumnRow[];
  if (columns.length === 0) {
    return;
  }
  if (!columns.some((column) => column.name === 'start_date')) {
    sqlite.exec('ALTER TABLE issues ADD COLUMN start_date TEXT');
  }
}
