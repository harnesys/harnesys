import { sqlLiteral } from './org-sql-run-org.ts';
import type { ColumnInfo } from './org-sql-usage.ts';

const RUNTIME_AUX_ORG_TABLES = [
  'run_snapshots',
  'org_audit',
  'signals',
  'compaction_requests',
  'source_write_leases',
  'source_path_locks',
  'source_backup_selection',
] as const;

export function migrateRuntimeAuxOrgId(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
  orgId: string,
): void {
  const scoped = sqlLiteral(orgId);
  for (const table of RUNTIME_AUX_ORG_TABLES) {
    const columns = all(`PRAGMA table_info(${table})`);
    if (columns.length === 0) {
      continue;
    }
    if (!columns.some((column) => column.name === 'org_id')) {
      exec(`ALTER TABLE ${table} ADD COLUMN org_id TEXT NOT NULL DEFAULT ''`);
    }
    const missing = all(`SELECT 1 FROM ${table} WHERE org_id = '' OR org_id IS NULL LIMIT 1`);
    if (missing.length > 0) {
      exec(`UPDATE ${table} SET org_id = ${scoped} WHERE org_id = '' OR org_id IS NULL`);
    }
  }
}
