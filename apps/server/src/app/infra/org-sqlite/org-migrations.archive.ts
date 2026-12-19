import type { Database } from 'bun:sqlite';
import { addColumns } from './org-migrations.columns.ts';

export const ARCHIVE_MIGRATION_VERSION = '0089_archive';

export function applyArchiveMigration(sqlite: Database): void {
  addColumns(sqlite, 'threads', [{ name: 'archived_at', ddl: 'TEXT' }]);
  addColumns(sqlite, 'eval_benches', [{ name: 'archived_at', ddl: 'TEXT' }]);
}
