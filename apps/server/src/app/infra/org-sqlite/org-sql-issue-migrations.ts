import type { ColumnInfo } from './org-sql-migrations.ts';

export function migrateIssuesDispatchColumns(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
): void {
  if (!all) {
    return;
  }
  const present = new Set(all('PRAGMA table_info(issues)').map((col) => col.name));
  if (present.size === 0) {
    return;
  }
  const columns = [
    { name: 'blocked_reason', ddl: 'TEXT' },
    { name: 'retry_at', ddl: 'TEXT' },
  ];
  for (const column of columns) {
    if (!present.has(column.name)) {
      exec(`ALTER TABLE issues ADD COLUMN ${column.name} ${column.ddl}`);
    }
  }
}

export function migrateBoardRulesGuardsColumn(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
): void {
  if (!all) {
    return;
  }
  const present = new Set(all('PRAGMA table_info(board_rules)').map((col) => col.name));
  if (present.size === 0) {
    return;
  }
  if (!present.has('guards')) {
    exec(`ALTER TABLE board_rules ADD COLUMN guards TEXT NOT NULL DEFAULT '[]'`);
  }
}

export function migrateBoardRulesNameColumn(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
): void {
  if (!all) {
    return;
  }
  const present = new Set(all('PRAGMA table_info(board_rules)').map((col) => col.name));
  if (present.size === 0) {
    return;
  }
  if (!present.has('name')) {
    exec(`ALTER TABLE board_rules ADD COLUMN name TEXT`);
  }
}
