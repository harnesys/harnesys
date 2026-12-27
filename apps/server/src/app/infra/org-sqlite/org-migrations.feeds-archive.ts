import type { Database } from 'bun:sqlite';
import { addColumns } from './org-migrations.columns.ts';

export const FEEDS_ARCHIVE_MIGRATION_VERSION = '0101_feeds_archive';

export function applyFeedsArchiveMigration(sqlite: Database): void {
  addColumns(sqlite, 'feeds', [{ name: 'archived_at', ddl: 'TEXT' }]);
}
