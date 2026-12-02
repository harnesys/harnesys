import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { migrateLlmModelsOrgId } from './org-sql-llm.ts';
import type { ColumnInfo } from './org-sql-usage.ts';

const ORG_ID = 'org-legacy';

function legacyDb(): Database {
  const sqlite = new Database(':memory:');
  sqlite.exec(`
CREATE TABLE llm_models (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
INSERT INTO llm_models (id, provider_id, name, kind, created_at, updated_at)
VALUES ('model-1', 'provider-1', 'gpt', 'chat', '2026-01-01', '2026-01-01');
`);
  return sqlite;
}

function runMigration(sqlite: Database): void {
  migrateLlmModelsOrgId(
    (sql) => sqlite.exec(sql),
    (sql) => sqlite.query(sql).all() as ColumnInfo[],
    ORG_ID,
  );
}

describe('llm_models org_id migration', () => {
  test('adds and backfills the column, then reopens as a no-op', () => {
    const sqlite = legacyDb();
    runMigration(sqlite);
    const row = sqlite.query('SELECT org_id FROM llm_models WHERE id = ?').get('model-1') as {
      org_id: string;
    };
    expect(row.org_id).toBe(ORG_ID);
    runMigration(sqlite);
    expect(sqlite.query('SELECT count(*) AS count FROM llm_models').get()).toEqual({ count: 1 });
    sqlite.close();
  });
});
