import type { Database } from 'bun:sqlite';
import { rebuildIssuesFts } from './org-sql-issues-fts.ts';

export const ISSUE_SEARCH_FTS_MIGRATION_VERSION = '0106_issue_search_fts';

export function applyIssueSearchFtsMigration(sqlite: Database): void {
  const table = sqlite
    .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'issues'")
    .get() as { name: string } | null;
  if (table === null) {
    return;
  }
  rebuildIssuesFts((sql) => sqlite.exec(sql));
}
