import type { Database } from 'bun:sqlite';

export interface MigrationColumn {
  name: string;
  ddl: string;
}

export function addColumns(
  sqlite: Database,
  table: string,
  columns: readonly MigrationColumn[],
): void {
  const present = sqlite.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (present.length === 0) {
    return;
  }
  for (const column of columns) {
    if (!present.some((existing) => existing.name === column.name)) {
      sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column.name} ${column.ddl}`);
    }
  }
}

export function tableHasColumns(
  sqlite: Database,
  table: string,
  required: readonly string[],
): boolean {
  const present = sqlite.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (present.length === 0) {
    return false;
  }
  return required.every((name) => present.some((column) => column.name === name));
}
