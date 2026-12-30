import { migrateSqliteColumns } from './org-sql.ts';
import type { ColumnInfo } from './org-sql-usage.ts';

export function migrateOrgExecutionSandboxMode(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
): void {
  if (!all) {
    return;
  }
  migrateSqliteColumns(exec, all, 'org_execution_settings', [
    { name: 'default_host_sandbox_mode', ddl: `TEXT NOT NULL DEFAULT 'off'` },
  ]);
}
