import { sqlLiteral } from './org-sql-run-org.ts';
import type { ColumnInfo } from './org-sql-usage.ts';

export const CREATE_THREAD_LOG_DELETIONS_SQL = `
CREATE TABLE IF NOT EXISTS thread_log_deletions (
  org_id TEXT NOT NULL DEFAULT '',
  thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  from_thread_seq INTEGER NOT NULL,
  to_thread_seq INTEGER NOT NULL,
  deleted_at INTEGER NOT NULL,
  PRIMARY KEY (thread_id, from_thread_seq)
);
CREATE INDEX IF NOT EXISTS thread_log_deletions_thread_idx
  ON thread_log_deletions(org_id, thread_id);
`;

export function migrateThreadLogDeletionsOrgId(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
  orgId: string,
): void {
  const columns = all('PRAGMA table_info(thread_log_deletions)');
  if (columns.length === 0) {
    return;
  }
  if (!columns.some((column) => column.name === 'org_id')) {
    exec(`ALTER TABLE thread_log_deletions ADD COLUMN org_id TEXT NOT NULL DEFAULT ''`);
  }
  const missing = all(
    `SELECT 1 FROM thread_log_deletions WHERE org_id = '' OR org_id IS NULL LIMIT 1`,
  );
  if (missing.length > 0) {
    exec(
      `UPDATE thread_log_deletions SET org_id = ${sqlLiteral(orgId)} WHERE org_id = '' OR org_id IS NULL`,
    );
  }
  const index = all('PRAGMA index_info(thread_log_deletions_thread_idx)');
  if (index[0]?.name === 'org_id') {
    return;
  }
  exec('DROP INDEX IF EXISTS thread_log_deletions_thread_idx');
  exec(`CREATE INDEX IF NOT EXISTS thread_log_deletions_thread_idx
    ON thread_log_deletions(org_id, thread_id)`);
}
