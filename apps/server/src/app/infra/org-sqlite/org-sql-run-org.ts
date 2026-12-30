import type { ColumnInfo } from './org-sql-usage.ts';

export interface OrgIndexDdl {
  table: string;
  name: string;
  sql: string;
}

export const RUN_ORG_INDEXES: readonly OrgIndexDdl[] = [
  {
    table: 'runs',
    name: 'runs_active_root_idx',
    sql: `CREATE UNIQUE INDEX IF NOT EXISTS runs_active_root_idx ON runs(org_id, thread_id)
  WHERE parent_run_id IS NULL AND status IN ('queued', 'running', 'needs_input', 'waiting')`,
  },
  {
    table: 'runs',
    name: 'runs_claim_idx',
    sql: 'CREATE INDEX IF NOT EXISTS runs_claim_idx ON runs(org_id, status, created_at)',
  },
  {
    table: 'runs',
    name: 'runs_ask_ttl_idx',
    sql: 'CREATE INDEX IF NOT EXISTS runs_ask_ttl_idx ON runs(org_id, status, updated_at)',
  },
  {
    table: 'runs',
    name: 'runs_wait_fire_idx',
    sql: 'CREATE INDEX IF NOT EXISTS runs_wait_fire_idx ON runs(org_id, status, wait_fire_at)',
  },
  {
    table: 'runs',
    name: 'runs_wake_key_idx',
    sql: 'CREATE INDEX IF NOT EXISTS runs_wake_key_idx ON runs(org_id, status, wake_key)',
  },
  {
    table: 'runs',
    name: 'runs_thread_idx',
    sql: 'CREATE INDEX IF NOT EXISTS runs_thread_idx ON runs(org_id, thread_id)',
  },
  {
    table: 'runs',
    name: 'runs_parent_idx',
    sql: 'CREATE INDEX IF NOT EXISTS runs_parent_idx ON runs(org_id, parent_run_id, created_at)',
  },
];

export const RUN_LOCATOR_ORG_INDEXES: readonly OrgIndexDdl[] = [
  {
    table: 'runs',
    name: 'runs_thread_start_seq_idx',
    sql: 'CREATE INDEX IF NOT EXISTS runs_thread_start_seq_idx ON runs(org_id, thread_id, start_thread_seq)',
  },
  {
    table: 'runs',
    name: 'runs_root_run_idx',
    sql: 'CREATE INDEX IF NOT EXISTS runs_root_run_idx ON runs(org_id, root_run_id)',
  },
];

export const EVENT_CLAIM_ORG_INDEXES: readonly OrgIndexDdl[] = [
  {
    table: 'event_claims',
    name: 'event_claims_node_idx',
    sql: 'CREATE INDEX IF NOT EXISTS event_claims_node_idx ON event_claims(org_id, node_id, lease_until)',
  },
  {
    table: 'event_claims',
    name: 'event_claims_lease_idx',
    sql: 'CREATE INDEX IF NOT EXISTS event_claims_lease_idx ON event_claims(org_id, lease_until) WHERE done_at IS NULL',
  },
];

export const CREATE_RUNS_SQL = `
CREATE TABLE IF NOT EXISTS runs (
  run_id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
  agent_name TEXT NOT NULL,
  status TEXT NOT NULL,
  interrupt_id TEXT,
  wait_fire_at INTEGER,
  wake_key TEXT,
  parent_run_id TEXT,
  attempt INTEGER NOT NULL DEFAULT 1,
  lease_instance_id TEXT,
  lease_expires_at INTEGER,
  lease_epoch INTEGER NOT NULL DEFAULT 0,
  last_seq INTEGER NOT NULL DEFAULT 0,
  start_thread_seq INTEGER NOT NULL DEFAULT 0,
  end_thread_seq INTEGER,
  root_run_id TEXT,
  started_by_user_id TEXT,
  via TEXT NOT NULL DEFAULT 'direct',
  on_node_id TEXT,
  environment TEXT,
  purpose TEXT,
  trigger_instance_id TEXT,
  stop_reason TEXT,
  started_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
${orgIndexesSql(RUN_ORG_INDEXES)}
`;

export const CREATE_RUN_EVENTS_SQL = `
CREATE TABLE IF NOT EXISTS run_events (
  org_id TEXT NOT NULL,
  thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  thread_seq INTEGER NOT NULL,
  run_id TEXT REFERENCES runs(run_id) ON DELETE CASCADE,
  seq INTEGER,
  type TEXT NOT NULL,
  timestamp INTEGER NOT NULL,
  metadata TEXT,
  client_event_id TEXT,
  conversational INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (thread_id, thread_seq)
);
CREATE UNIQUE INDEX IF NOT EXISTS run_events_run_seq_idx
  ON run_events(run_id, seq) WHERE run_id IS NOT NULL AND seq IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS run_events_client_idx
  ON run_events(thread_id, client_event_id)
  WHERE conversational = 1 AND client_event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS run_events_client_lookup_idx
  ON run_events(thread_id, client_event_id) WHERE client_event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS run_events_conversation_idx
  ON run_events(thread_id, thread_seq) WHERE conversational = 1;
CREATE INDEX IF NOT EXISTS run_events_thread_run_idx
  ON run_events(thread_id, run_id, thread_seq);
CREATE INDEX IF NOT EXISTS run_events_org_thread_type_seq_idx
  ON run_events(org_id, thread_id, type, thread_seq);
`;

const RUN_PATH_ORG_TABLES = ['runs', 'run_events', 'event_claims'] as const;

export function orgIndexesSql(indexes: readonly OrgIndexDdl[]): string {
  return indexes.map((index) => `${index.sql};`).join('\n');
}

export function migrateRunPathOrgId(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
  orgId: string,
): void {
  const scoped = sqlLiteral(orgId);
  const presentTables = new Set<string>();
  for (const table of RUN_PATH_ORG_TABLES) {
    const columns = all(`PRAGMA table_info(${table})`);
    if (columns.length === 0) {
      continue;
    }
    presentTables.add(table);
    if (!columns.some((column) => column.name === 'org_id')) {
      exec(`ALTER TABLE ${table} ADD COLUMN org_id TEXT NOT NULL DEFAULT ''`);
    }
    const missing = all(`SELECT 1 FROM ${table} WHERE org_id = '' OR org_id IS NULL LIMIT 1`);
    if (missing.length > 0) {
      exec(`UPDATE ${table} SET org_id = ${scoped} WHERE org_id = '' OR org_id IS NULL`);
    }
  }
  for (const index of [...RUN_ORG_INDEXES, ...EVENT_CLAIM_ORG_INDEXES]) {
    if (!presentTables.has(index.table)) {
      continue;
    }
    const info = all(`PRAGMA index_info(${index.name})`);
    if (info[0]?.name === 'org_id') {
      continue;
    }
    exec(`DROP INDEX IF EXISTS ${index.name}`);
    exec(`${index.sql};`);
  }
}

export function sqlLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}
