import { sqlLiteral } from './org-sql-run-org.ts';
import type { ColumnInfo } from './org-sql-usage.ts';

const APPROVALS_RUN_INTERRUPT_INDEX_SQL = `CREATE UNIQUE INDEX IF NOT EXISTS approvals_run_interrupt
  ON approvals(org_id, run_id, interrupt_id)
  WHERE status <> 'superseded'`;

const APPROVALS_STATUS_INDEX_SQL = `CREATE INDEX IF NOT EXISTS approvals_status
  ON approvals(org_id, status)`;

export function migrateApprovalsOrgId(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
  orgId: string,
): void {
  const columns = all('PRAGMA table_info(approvals)');
  if (columns.length === 0) {
    return;
  }
  if (!columns.some((column) => column.name === 'org_id')) {
    exec(`ALTER TABLE approvals ADD COLUMN org_id TEXT NOT NULL DEFAULT ''`);
  }
  const missing = all(`SELECT 1 FROM approvals WHERE org_id = '' OR org_id IS NULL LIMIT 1`);
  if (missing.length > 0) {
    exec(`UPDATE approvals SET org_id = ${sqlLiteral(orgId)} WHERE org_id = '' OR org_id IS NULL`);
  }
  ensureOrgIndex(exec, all, 'approvals_run_interrupt', APPROVALS_RUN_INTERRUPT_INDEX_SQL);
  ensureOrgIndex(exec, all, 'approvals_status', APPROVALS_STATUS_INDEX_SQL);
}

function ensureOrgIndex(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
  name: string,
  sql: string,
): void {
  const info = all(`PRAGMA index_info(${name})`);
  if (info.length === 0) {
    exec(sql);
    return;
  }
  if (info[0]?.name === 'org_id') {
    return;
  }
  exec(`DROP INDEX IF EXISTS ${name}`);
  exec(sql);
}
