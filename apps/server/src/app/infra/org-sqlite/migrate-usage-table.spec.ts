import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { migrateUsageTable } from './org-sql.ts';

const LEGACY_USAGE_SQL = `
CREATE TABLE usage (
  id TEXT PRIMARY KEY,
  ts TEXT NOT NULL,
  project_id TEXT,
  agent_id TEXT,
  run_id TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL,
  output_tokens INTEGER NOT NULL,
  cache_read_tokens INTEGER,
  cache_write_tokens INTEGER,
  reasoning_tokens INTEGER,
  cost_usd INTEGER NOT NULL DEFAULT 0,
  pricing_source TEXT NOT NULL DEFAULT 'none'
);
CREATE INDEX usage_ts_idx ON usage(ts);
CREATE INDEX usage_agent_idx ON usage(agent_id);
CREATE INDEX usage_project_idx ON usage(project_id);
CREATE TABLE price_overrides (
  model TEXT PRIMARY KEY,
  input_per_1m INTEGER NOT NULL,
  output_per_1m INTEGER NOT NULL
);
`;

const ANALYTICS_USAGE_SQL = `
CREATE TABLE usage (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT '',
  ts TEXT NOT NULL,
  thread_id TEXT,
  project_id TEXT,
  user_id TEXT,
  agent_id TEXT,
  run_id TEXT NOT NULL,
  model TEXT NOT NULL,
  model_id TEXT,
  input_tokens INTEGER NOT NULL,
  output_tokens INTEGER NOT NULL,
  cache_read_tokens INTEGER,
  cache_write_tokens INTEGER,
  reasoning_tokens INTEGER,
  images INTEGER,
  duration_ms INTEGER,
  request_kind TEXT NOT NULL DEFAULT 'chat',
  cost_usd REAL NOT NULL DEFAULT 0,
  pricing_source TEXT NOT NULL DEFAULT 'none'
);
CREATE TABLE price_overrides (
  org_id TEXT NOT NULL DEFAULT '',
  model_id TEXT PRIMARY KEY,
  input_per_1m REAL NOT NULL,
  output_per_1m REAL NOT NULL
);
`;

function columnTypes(sqlite: Database, table: string): Record<string, string> {
  const rows = sqlite.query(`PRAGMA table_info(${table})`).all() as Array<{
    name: string;
    type: string;
  }>;
  const out: Record<string, string> = {};
  for (const row of rows) {
    out[row.name] = row.type;
  }
  return out;
}

describe('migrateUsageTable', () => {
  test('rebuilds usage with REAL cost and model_id, keeping rows', () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec(LEGACY_USAGE_SQL);
      sqlite.run(
        `INSERT INTO usage (id, ts, run_id, model, input_tokens, output_tokens, cost_usd, pricing_source)
         VALUES ('u-1', '2026-10-21T00:00:00.000Z', 'r-1', 'gpt-4o', 10, 5, 0, 'none')`,
      );

      migrateUsageTable(
        (sql) => {
          sqlite.exec(sql);
        },
        (sql) => sqlite.query(sql).all() as Array<{ name: string; type: string }>,
      );

      const types = columnTypes(sqlite, 'usage');
      expect(types.cost_usd).toBe('REAL');
      expect(types.model_id).toBe('TEXT');
      const rows = sqlite.query(`SELECT id, model, cost_usd FROM usage`).all() as Array<{
        id: string;
        model: string;
        cost_usd: number;
      }>;
      expect(rows).toEqual([{ id: 'u-1', model: 'gpt-4o', cost_usd: 0 }]);
      const indexes = sqlite
        .query(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'usage'`)
        .all() as Array<{ name: string }>;
      expect(indexes.map((row) => row.name)).toContain('usage_ts_idx');
    } finally {
      sqlite.close();
    }
  });

  test('rebuilds price_overrides keyed by model_id', () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec(LEGACY_USAGE_SQL);
      sqlite.run(`INSERT INTO price_overrides VALUES ('gpt-4o', 3, 15)`);

      migrateUsageTable(
        (sql) => {
          sqlite.exec(sql);
        },
        (sql) => sqlite.query(sql).all() as Array<{ name: string; type: string }>,
      );

      const types = columnTypes(sqlite, 'price_overrides');
      expect(types.model_id).toBe('TEXT');
      expect(types.input_per_1m).toBe('REAL');
      expect(sqlite.query(`SELECT * FROM price_overrides`).all()).toEqual([]);
    } finally {
      sqlite.close();
    }
  });

  test('adds the images column without rebuilding the table', () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec(LEGACY_USAGE_SQL);
      sqlite.run(
        `INSERT INTO usage (id, ts, run_id, model, input_tokens, output_tokens, cost_usd, pricing_source)
         VALUES ('u-1', '2026-10-21T00:00:00.000Z', 'r-1', 'gpt-4o', 10, 5, 0, 'none')`,
      );

      migrateUsageTable(
        (sql) => {
          sqlite.exec(sql);
        },
        (sql) => sqlite.query(sql).all() as Array<{ name: string; type: string }>,
      );

      const types = columnTypes(sqlite, 'usage');
      expect(types.images).toBe('INTEGER');
      const rows = sqlite.query(`SELECT id, images FROM usage`).all() as Array<{
        id: string;
        images: number | null;
      }>;
      expect(rows).toEqual([{ id: 'u-1', images: null }]);
    } finally {
      sqlite.close();
    }
  });
  test('backfills kind and purpose from request_kind and makes run_id nullable', () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec(ANALYTICS_USAGE_SQL);
      for (const [id, requestKind] of [
        ['u-chat', 'chat'],
        ['u-memory', 'memory'],
        ['u-compact', 'compact'],
      ] as const) {
        sqlite.run(
          `INSERT INTO usage (id, ts, run_id, model, input_tokens, output_tokens, request_kind, cost_usd, pricing_source)
           VALUES (?, '2026-10-21T00:00:00.000Z', 'r-1', 'gpt-4o', 10, 5, ?, 0, 'none')`,
          [id, requestKind],
        );
      }

      migrateUsageTable(
        (sql) => {
          sqlite.exec(sql);
        },
        (sql) => sqlite.query(sql).all() as Array<{ name: string; type: string; notnull: number }>,
      );

      const rows = sqlite
        .query(`SELECT id, kind, purpose, status FROM usage ORDER BY id`)
        .all() as Array<{ id: string; kind: string; purpose: string; status: string }>;
      expect(rows).toEqual([
        { id: 'u-chat', kind: 'chat', purpose: 'run.chat', status: 'ok' },
        { id: 'u-compact', kind: 'chat', purpose: 'run.compact', status: 'ok' },
        { id: 'u-memory', kind: 'chat', purpose: 'memory.consolidate', status: 'ok' },
      ]);

      sqlite.run(
        `INSERT INTO usage (id, ts, run_id, model, input_tokens, output_tokens, cost_usd, pricing_source)
         VALUES ('u-runless', '2026-10-21T00:00:00.000Z', NULL, 'gpt-4o', 1, 1, 0, 'none')`,
      );
      const runless = sqlite
        .query(`SELECT run_id, kind, purpose, status FROM usage WHERE id = 'u-runless'`)
        .get() as { run_id: string | null; kind: string; purpose: string; status: string };
      expect(runless).toEqual({ run_id: null, kind: 'chat', purpose: 'run.chat', status: 'ok' });

      const indexes = sqlite
        .query(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'usage'`)
        .all() as Array<{ name: string }>;
      expect(indexes.map((row) => row.name)).toContain('usage_purpose_ts_idx');
    } finally {
      sqlite.close();
    }
  });
});
