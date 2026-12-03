import type { Database } from 'bun:sqlite';
import {
  CREATE_ESCALATION_SCHEMA_SQL,
  CREATE_ISSUE_EXECUTIONS_ISSUE_UPDATED_INDEX_SQL,
  CREATE_ISSUES_OPEN_UNASSIGNED_INDEX_SQL,
} from './org-sql-escalation.ts';

export const ESCALATIONS_MIGRATION_VERSION = '0046_escalations';

export function applyEscalationsMigration(sqlite: Database): void {
  sqlite.exec(CREATE_ESCALATION_SCHEMA_SQL);
  if (tableExists(sqlite, 'issue_executions')) {
    sqlite.exec(CREATE_ISSUE_EXECUTIONS_ISSUE_UPDATED_INDEX_SQL);
  }
  if (tableExists(sqlite, 'issues')) {
    sqlite.exec(CREATE_ISSUES_OPEN_UNASSIGNED_INDEX_SQL);
  }
}

function tableExists(sqlite: Database, table: string): boolean {
  const row = sqlite
    .query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(table);
  return row !== null;
}
