import type { Database } from 'bun:sqlite';
import { rebuildRunEventsFts } from './org-sql-run-events-fts.ts';

export const THREAD_SEARCH_FTS_MIGRATION_VERSION = '0104_thread_search_fts';

export function applyThreadSearchFtsMigration(sqlite: Database): void {
  const table = sqlite
    .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'run_events'")
    .get() as { name: string } | null;
  if (table === null) {
    return;
  }
  rebuildRunEventsFts((sql) => sqlite.exec(sql));
}
