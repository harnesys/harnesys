import type { Database } from 'bun:sqlite';

export const THREAD_ISSUE_TITLES_MIGRATION_VERSION = '0053_thread_issue_titles';

const ISSUE_TITLE_PREFIX = 'Issue: ';

export function applyThreadIssueTitlesMigration(sqlite: Database): void {
  if (!tableExists(sqlite, 'threads')) {
    return;
  }
  const update = sqlite.prepare('UPDATE threads SET title = ? WHERE id = ?');
  const rows = sqlite
    .query('SELECT id, title FROM threads WHERE kind = ? AND title LIKE ?')
    .all('issue', `${ISSUE_TITLE_PREFIX}%`) as Array<{ id: string; title: string }>;
  for (const row of rows) {
    update.run(row.title.slice(ISSUE_TITLE_PREFIX.length), row.id);
  }
}

function tableExists(sqlite: Database, table: string): boolean {
  const row = sqlite
    .query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(table);
  return row !== null;
}
