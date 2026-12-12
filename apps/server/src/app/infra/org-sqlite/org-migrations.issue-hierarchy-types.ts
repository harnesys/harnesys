import type { Database } from 'bun:sqlite';
import { backupOrgDatabase } from './org-migration-backup.ts';
import {
  CREATE_ISSUES_CLIENT_KEY_INDEX_SQL,
  CREATE_ISSUES_OPEN_UNASSIGNED_INDEX_SQL,
  ISSUES_INDEXES_SQL,
  ISSUES_TABLE_BODY_SQL,
} from './org-sql-issues.ts';

export const ISSUE_HIERARCHY_TYPES_MIGRATION_VERSION = '0072_issue_hierarchy_types';

interface TableInfoRow {
  name: string;
}

interface TableSqlRow {
  sql: string | null;
}

export function prepareIssueHierarchyTypesMigration(sqlite: Database, orgId: string): void {
  if (!tableExists(sqlite, 'issues') || hasHierarchyTypes(sqlite)) {
    return;
  }
  backupOrgDatabase(sqlite, orgId);
}

export function applyIssueHierarchyTypesMigration(sqlite: Database): void {
  if (!tableExists(sqlite, 'issues') || hasHierarchyTypes(sqlite)) {
    return;
  }
  rebuildIssues(sqlite);
}

function rebuildIssues(sqlite: Database): void {
  const issueCount = countRows(sqlite, 'issues');
  sqlite.exec(`CREATE TABLE issues_new (${ISSUES_TABLE_BODY_SQL})`);
  const columnList = copiedColumns(sqlite).join(', ');
  sqlite.exec(`INSERT INTO issues_new (${columnList}) SELECT ${columnList} FROM issues`);
  const copiedCount = countRows(sqlite, 'issues_new');
  if (copiedCount !== issueCount) {
    throw new Error(
      `issue hierarchy types migration copied ${copiedCount} of ${issueCount} issues`,
    );
  }
  sqlite.exec('DROP TABLE issues');
  sqlite.exec('ALTER TABLE issues_new RENAME TO issues');
  sqlite.exec(ISSUES_INDEXES_SQL);
  sqlite.exec(CREATE_ISSUES_OPEN_UNASSIGNED_INDEX_SQL);
  sqlite.exec(CREATE_ISSUES_CLIENT_KEY_INDEX_SQL);
}

function copiedColumns(sqlite: Database): string[] {
  const legacy = tableColumns(sqlite, 'issues');
  const next = new Set(tableColumns(sqlite, 'issues_new'));
  const missing = legacy.filter((column) => !next.has(column));
  if (missing.length > 0) {
    throw new Error(`issue hierarchy types migration lost issues columns: ${missing.join(', ')}`);
  }
  return legacy;
}

function tableColumns(sqlite: Database, table: string): string[] {
  const rows = sqlite.query(`PRAGMA table_info(${table})`).all() as TableInfoRow[];
  return rows.map((row) => row.name);
}

function hasHierarchyTypes(sqlite: Database): boolean {
  const row = sqlite
    .query(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'issues'`)
    .get() as TableSqlRow | null;
  return row?.sql?.includes("'story'") ?? false;
}

function countRows(sqlite: Database, table: string): number {
  const row = sqlite.query(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number };
  return row.count;
}

function tableExists(sqlite: Database, table: string): boolean {
  const row = sqlite
    .query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(table);
  return row !== null;
}
