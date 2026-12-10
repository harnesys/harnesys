import type { ColumnInfo } from './org-sql-migrations.ts';

const STATUS_AGED_EVENT_GUARD = "event != 'issue.status_aged'";

const ESCALATION_POLICY_ORG_EVENT_INDEX_DDL = `CREATE UNIQUE INDEX IF NOT EXISTS escalation_policies_org_event
  ON escalation_policies(org_id, event) WHERE department_id IS NULL AND event != 'issue.status_aged'`;

const ESCALATION_POLICY_DEPT_EVENT_INDEX_DDL = `CREATE UNIQUE INDEX IF NOT EXISTS escalation_policies_dept_event
  ON escalation_policies(org_id, department_id, event) WHERE department_id IS NOT NULL AND event != 'issue.status_aged'`;

interface IndexSqlRow {
  name?: string;
  sql?: string | null;
}

export function migrateEscalationPolicyStatusAgedColumns(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
): void {
  const columns = new Set(all('PRAGMA table_info(escalation_policies)').map((col) => col.name));
  if (columns.size === 0) {
    return;
  }
  if (!columns.has('status_keys')) {
    exec('ALTER TABLE escalation_policies ADD COLUMN status_keys TEXT');
  }
  if (!columns.has('board_id')) {
    exec(
      'ALTER TABLE escalation_policies ADD COLUMN board_id TEXT REFERENCES issue_boards(id) ON DELETE CASCADE',
    );
  }
  recreateEscalationPolicyEventIndexes(exec, all);
}

function recreateEscalationPolicyEventIndexes(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
): void {
  const rows = all(
    `SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'escalation_policies'`,
  ) as IndexSqlRow[];
  const entries: ReadonlyArray<readonly [string, string]> = [
    ['escalation_policies_org_event', ESCALATION_POLICY_ORG_EVENT_INDEX_DDL],
    ['escalation_policies_dept_event', ESCALATION_POLICY_DEPT_EVENT_INDEX_DDL],
  ];
  for (const [name, ddl] of entries) {
    const stored = rows.find((row) => row.name === name)?.sql ?? '';
    if (stored.includes(STATUS_AGED_EVENT_GUARD)) {
      continue;
    }
    exec(`DROP INDEX IF EXISTS ${name}`);
    exec(ddl);
  }
}
