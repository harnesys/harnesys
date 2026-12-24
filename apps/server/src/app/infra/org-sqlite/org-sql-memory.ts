import type { ColumnInfo } from './org-sql-usage.ts';

export const CREATE_MEMORY_TRACES_SQL = `
CREATE TABLE IF NOT EXISTS memory_traces (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  fact_id TEXT NOT NULL,
  text TEXT NOT NULL,
  importance INTEGER NOT NULL,
  verdict TEXT NOT NULL CHECK (verdict IN ('promoted', 'dropped', 'fallback')),
  probability REAL,
  threshold REAL NOT NULL,
  model TEXT,
  reason TEXT,
  instructions TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS memory_traces_org_agent_created_idx
  ON memory_traces(org_id, agent_name, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS memory_traces_org_agent_fact_idx
  ON memory_traces(org_id, agent_name, fact_id);
`;

export const CREATE_MEMORY_RETRIEVALS_SQL = `
CREATE TABLE IF NOT EXISTS memory_retrievals (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  thread_id TEXT,
  run_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('project', 'search', 'get')),
  query_hash TEXT NOT NULL,
  fact_id TEXT NOT NULL,
  score REAL,
  similarity REAL,
  rank INTEGER NOT NULL,
  shown INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS memory_retrievals_org_agent_created_idx
  ON memory_retrievals(org_id, agent_name, created_at);
`;

export function migrateMemoryTraceFactIndex(exec: (sql: string) => void): void {
  exec(`DELETE FROM memory_traces
    WHERE rowid NOT IN (
      SELECT MAX(rowid) FROM memory_traces GROUP BY org_id, agent_name, fact_id
    )`);
  exec(`CREATE UNIQUE INDEX IF NOT EXISTS memory_traces_org_agent_fact_idx
    ON memory_traces(org_id, agent_name, fact_id)`);
}

export function migrateMemoryTracesInstructionsColumn(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
): void {
  const present = new Set(all('PRAGMA table_info(memory_traces)').map((col) => col.name));
  if (!present.has('instructions')) {
    exec('ALTER TABLE memory_traces ADD COLUMN instructions TEXT');
  }
}

export function migrateAgentMemoryConsolidationColumns(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
): void {
  const present = new Set(all('PRAGMA table_info(memory_facts)').map((col) => col.name));
  const columns = [
    { name: 'importance', ddl: 'INTEGER NOT NULL DEFAULT 5' },
    { name: 'last_accessed_at', ddl: 'TEXT' },
    { name: 'access_count', ddl: 'INTEGER NOT NULL DEFAULT 0' },
    { name: 'superseded_by', ddl: 'TEXT' },
  ];
  for (const column of columns) {
    if (!present.has(column.name)) {
      exec(`ALTER TABLE memory_facts ADD COLUMN ${column.name} ${column.ddl}`);
    }
  }
}

export function migrateAgentMemoryEmbeddingColumns(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
): void {
  const present = new Set(all('PRAGMA table_info(memory_facts)').map((col) => col.name));
  const columns = [
    { name: 'embedding', ddl: 'BLOB' },
    { name: 'embedding_model', ddl: 'TEXT' },
    { name: 'embed_error', ddl: 'TEXT' },
  ];
  for (const column of columns) {
    if (!present.has(column.name)) {
      exec(`ALTER TABLE memory_facts ADD COLUMN ${column.name} ${column.ddl}`);
    }
  }
}

export function migrateAgentMemoryPromotedColumn(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
): void {
  const present = new Set(all('PRAGMA table_info(memory_facts)').map((col) => col.name));
  if (!present.has('promoted_at')) {
    exec('ALTER TABLE memory_facts ADD COLUMN promoted_at TEXT');
  }
}

export function migrateAgentMemoryArchiveColumn(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
): void {
  const present = new Set(all('PRAGMA table_info(memory_facts)').map((col) => col.name));
  if (!present.has('archived_at')) {
    exec('ALTER TABLE memory_facts ADD COLUMN archived_at TEXT');
  }
}
