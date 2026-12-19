import type { ColumnInfo } from './org-sql-usage.ts';

export function migrateThreadsArchiveColumn(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
): void {
  const present = new Set(all('PRAGMA table_info(threads)').map((col) => col.name));
  if (present.size > 0 && !present.has('archived_at')) {
    exec('ALTER TABLE threads ADD COLUMN archived_at TEXT');
  }
}
