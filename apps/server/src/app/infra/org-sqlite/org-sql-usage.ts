import { sqlLiteral } from './org-sql-run-org.ts';

export interface ColumnInfo {
  name: string;
  type?: string;
  notnull?: number;
}

const USAGE_ORG_TABLES = ['usage', 'budget_marks', 'price_overrides'] as const;

const USAGE_ANALYTICS_COLUMNS: { name: string; ddl: string }[] = [
  { name: 'thread_id', ddl: 'thread_id TEXT' },
  { name: 'user_id', ddl: 'user_id TEXT' },
  { name: 'duration_ms', ddl: 'duration_ms INTEGER' },
  { name: 'provider_cost_usd', ddl: 'provider_cost_usd REAL' },
  { name: 'input_price_per_1m', ddl: 'input_price_per_1m REAL' },
  { name: 'output_price_per_1m', ddl: 'output_price_per_1m REAL' },
  { name: 'cache_read_price_per_1m', ddl: 'cache_read_price_per_1m REAL' },
  { name: 'cache_write_price_per_1m', ddl: 'cache_write_price_per_1m REAL' },
  { name: 'image_price_usd', ddl: 'image_price_usd REAL' },
  { name: 'request_price_usd', ddl: 'request_price_usd REAL' },
  { name: 'idempotency_key', ddl: 'idempotency_key TEXT' },
];

export function migrateUsageOrgId(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
  orgId: string,
): void {
  const scoped = sqlLiteral(orgId);
  for (const table of USAGE_ORG_TABLES) {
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

export function migrateUsageTable(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
): void {
  let columns = all(`PRAGMA table_info(usage)`);
  if (columns.length === 0) {
    return;
  }
  if (usageNeedsRebuild(columns)) {
    rebuildUsageTable(exec, new Set(columns.map((column) => column.name)));
    columns = all(`PRAGMA table_info(usage)`);
  }
  const present = new Set(columns.map((column) => column.name));
  if (!present.has('org_id')) {
    exec(`ALTER TABLE usage ADD COLUMN org_id TEXT NOT NULL DEFAULT ''`);
  }
  if (!present.has('reasoning_tokens')) {
    exec(`ALTER TABLE usage ADD COLUMN reasoning_tokens INTEGER`);
  }
  if (!present.has('model_id')) {
    exec(`ALTER TABLE usage ADD COLUMN model_id TEXT`);
  }
  if (!present.has('images')) {
    exec(`ALTER TABLE usage ADD COLUMN images INTEGER`);
  }
  for (const column of USAGE_ANALYTICS_COLUMNS) {
    if (!present.has(column.name)) {
      exec(`ALTER TABLE usage ADD COLUMN ${column.ddl}`);
    }
  }
  ensureUsageIndexes(exec);
  migratePriceOverridesTable(exec, all);
}

function usageNeedsRebuild(columns: ColumnInfo[]): boolean {
  const present = new Set(columns.map((column) => column.name));
  const costType = columns.find((column) => column.name === 'cost_usd')?.type?.toUpperCase();
  if (costType !== undefined && costType !== 'REAL') {
    return true;
  }
  if (!present.has('kind') || !present.has('purpose') || !present.has('status')) {
    return true;
  }
  const runId = columns.find((column) => column.name === 'run_id');
  return runId !== undefined && (runId.notnull ?? 0) === 1;
}

function ensureUsageIndexes(exec: (sql: string) => void): void {
  exec(`
CREATE INDEX IF NOT EXISTS usage_ts_idx ON usage(ts);
CREATE INDEX IF NOT EXISTS usage_agent_idx ON usage(agent_id);
CREATE INDEX IF NOT EXISTS usage_project_idx ON usage(project_id);
CREATE INDEX IF NOT EXISTS usage_org_ts_idx ON usage(org_id, ts);
CREATE INDEX IF NOT EXISTS usage_org_run_idx ON usage(org_id, run_id);
CREATE INDEX IF NOT EXISTS usage_org_agent_ts_idx ON usage(org_id, agent_id, ts);
CREATE INDEX IF NOT EXISTS usage_org_model_ts_idx ON usage(org_id, model, ts);
CREATE INDEX IF NOT EXISTS usage_org_thread_ts_idx ON usage(org_id, thread_id, ts);
CREATE INDEX IF NOT EXISTS usage_purpose_ts_idx ON usage(purpose, ts);
CREATE UNIQUE INDEX IF NOT EXISTS usage_idempotency_idx ON usage(org_id, idempotency_key);
`);
}

function rebuildUsageTable(exec: (sql: string) => void, present: Set<string>): void {
  const expr = (name: string, fallback: string): string => (present.has(name) ? name : fallback);
  const purpose = present.has('request_kind')
    ? `CASE WHEN request_kind = 'memory' THEN 'memory.consolidate' WHEN request_kind = 'compact' THEN 'run.compact' ELSE 'run.chat' END`
    : `'run.chat'`;
  exec(`
CREATE TABLE usage_migrated (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT '',
  ts TEXT NOT NULL,
  thread_id TEXT,
  project_id TEXT,
  user_id TEXT,
  agent_id TEXT,
  run_id TEXT,
  model TEXT NOT NULL,
  model_id TEXT,
  input_tokens INTEGER NOT NULL,
  output_tokens INTEGER NOT NULL,
  cache_read_tokens INTEGER,
  cache_write_tokens INTEGER,
  reasoning_tokens INTEGER,
  images INTEGER,
  duration_ms INTEGER,
  kind TEXT NOT NULL DEFAULT 'chat',
  purpose TEXT NOT NULL DEFAULT 'run.chat',
  status TEXT NOT NULL DEFAULT 'ok',
  cost_usd REAL NOT NULL DEFAULT 0,
  pricing_source TEXT NOT NULL DEFAULT 'none',
  provider_cost_usd REAL,
  input_price_per_1m REAL,
  output_price_per_1m REAL,
  cache_read_price_per_1m REAL,
  cache_write_price_per_1m REAL,
  image_price_usd REAL,
  request_price_usd REAL,
  idempotency_key TEXT
);
INSERT INTO usage_migrated (
  id, org_id, ts, thread_id, project_id, user_id, agent_id, run_id, model, model_id,
  input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, reasoning_tokens, images,
  duration_ms, kind, purpose, status, cost_usd, pricing_source, provider_cost_usd,
  input_price_per_1m, output_price_per_1m, cache_read_price_per_1m, cache_write_price_per_1m,
  image_price_usd, request_price_usd, idempotency_key
)
SELECT
  id,
  ${expr('org_id', "''")},
  ts,
  ${expr('thread_id', 'NULL')},
  ${expr('project_id', 'NULL')},
  ${expr('user_id', 'NULL')},
  ${expr('agent_id', 'NULL')},
  ${expr('run_id', 'NULL')},
  model,
  ${expr('model_id', 'NULL')},
  input_tokens,
  output_tokens,
  ${expr('cache_read_tokens', 'NULL')},
  ${expr('cache_write_tokens', 'NULL')},
  ${expr('reasoning_tokens', 'NULL')},
  ${expr('images', 'NULL')},
  ${expr('duration_ms', 'NULL')},
  'chat',
  ${purpose},
  'ok',
  ${expr('cost_usd', '0')},
  ${expr('pricing_source', "'none'")},
  ${expr('provider_cost_usd', 'NULL')},
  ${expr('input_price_per_1m', 'NULL')},
  ${expr('output_price_per_1m', 'NULL')},
  ${expr('cache_read_price_per_1m', 'NULL')},
  ${expr('cache_write_price_per_1m', 'NULL')},
  ${expr('image_price_usd', 'NULL')},
  ${expr('request_price_usd', 'NULL')},
  ${expr('idempotency_key', 'NULL')}
FROM usage;
DROP TABLE usage;
ALTER TABLE usage_migrated RENAME TO usage;
`);
  ensureUsageIndexes(exec);
}

function migratePriceOverridesTable(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
): void {
  const columns = all(`PRAGMA table_info(price_overrides)`);
  if (columns.length === 0) {
    return;
  }
  const present = new Set(columns.map((column) => column.name));
  if (present.has('model_id')) {
    return;
  }
  exec(`
CREATE TABLE price_overrides_migrated (
  model_id TEXT PRIMARY KEY,
  input_per_1m REAL NOT NULL,
  output_per_1m REAL NOT NULL
);
DROP TABLE price_overrides;
ALTER TABLE price_overrides_migrated RENAME TO price_overrides;
`);
}
