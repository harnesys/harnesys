import { sqlLiteral } from './org-sql-run-org.ts';
import type { ColumnInfo } from './org-sql-usage.ts';

const THREAD_AGENTS_AGENT_INDEX_SQL = `CREATE INDEX IF NOT EXISTS thread_agents_agent_idx
  ON thread_agents(org_id, agent_id)`;

const ATTACHMENTS_THREAD_INDEX_SQL = `CREATE INDEX IF NOT EXISTS attachments_thread_idx
  ON attachments(org_id, thread_id)`;

const THREAD_PLANS_ORG_INDEX_SQL = `CREATE INDEX IF NOT EXISTS thread_plans_org_idx
  ON thread_plans(org_id)`;

interface PeripheralTable {
  table: string;
  indexName: string;
  indexSql: string;
}

const PERIPHERAL_TABLES: readonly PeripheralTable[] = [
  {
    table: 'thread_agents',
    indexName: 'thread_agents_agent_idx',
    indexSql: THREAD_AGENTS_AGENT_INDEX_SQL,
  },
  {
    table: 'attachments',
    indexName: 'attachments_thread_idx',
    indexSql: ATTACHMENTS_THREAD_INDEX_SQL,
  },
  {
    table: 'thread_plans',
    indexName: 'thread_plans_org_idx',
    indexSql: THREAD_PLANS_ORG_INDEX_SQL,
  },
];

export function migrateThreadPeripheralsOrgId(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
  orgId: string,
): void {
  for (const table of PERIPHERAL_TABLES) {
    if (!ensureOrgId(exec, all, table.table, orgId)) {
      continue;
    }
    ensureOrgIndex(exec, all, table.indexName, table.indexSql);
  }
}

function ensureOrgId(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
  table: string,
  orgId: string,
): boolean {
  const columns = all(`PRAGMA table_info(${table})`);
  if (columns.length === 0) {
    return false;
  }
  if (!columns.some((column) => column.name === 'org_id')) {
    exec(`ALTER TABLE ${table} ADD COLUMN org_id TEXT NOT NULL DEFAULT ''`);
  }
  const missing = all(`SELECT 1 FROM ${table} WHERE org_id = '' OR org_id IS NULL LIMIT 1`);
  if (missing.length > 0) {
    exec(`UPDATE ${table} SET org_id = ${sqlLiteral(orgId)} WHERE org_id = '' OR org_id IS NULL`);
  }
  return true;
}

function ensureOrgIndex(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
  name: string,
  sql: string,
): void {
  const info = all(`PRAGMA index_info(${name})`);
  if (info[0]?.name === 'org_id') {
    return;
  }
  exec(`DROP INDEX IF EXISTS ${name}`);
  exec(sql);
}
