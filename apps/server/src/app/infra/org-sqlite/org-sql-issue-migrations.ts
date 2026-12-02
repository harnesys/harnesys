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

export function migrateBoardStatusesOrgId(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
): void {
  if (!all) {
    return;
  }
  const present = all('PRAGMA table_info(board_statuses)');
  if (present.length === 0) {
    return;
  }
  if (!present.some((column) => column.name === 'org_id')) {
    exec(`ALTER TABLE board_statuses ADD COLUMN org_id TEXT NOT NULL DEFAULT ''`);
  }
  exec(`UPDATE board_statuses
    SET org_id = COALESCE((SELECT org_id FROM issue_boards WHERE id = board_id), '')
    WHERE org_id = '' OR org_id IS NULL`);
  exec('DROP INDEX IF EXISTS board_statuses_board_key_idx');
  exec(`CREATE UNIQUE INDEX IF NOT EXISTS board_statuses_board_key_idx
    ON board_statuses(org_id, board_id, key)`);
  exec('DROP INDEX IF EXISTS board_statuses_board_order_idx');
  exec(`CREATE INDEX IF NOT EXISTS board_statuses_board_order_idx
    ON board_statuses(org_id, board_id, "order")`);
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
