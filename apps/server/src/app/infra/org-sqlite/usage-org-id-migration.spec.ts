import { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { openOrgSqlite, teardownOrgSqlite } from './org-sqlite-session.ts';

const ORG_ID = 'org-usage-migration';

const LEGACY_USAGE_SQL = `
CREATE TABLE usage (
  id TEXT PRIMARY KEY,
  ts TEXT NOT NULL,
  project_id TEXT,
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
  cost_usd REAL NOT NULL DEFAULT 0,
  pricing_source TEXT NOT NULL DEFAULT 'none'
);
INSERT INTO usage (id, ts, run_id, model, input_tokens, output_tokens, cost_usd, pricing_source)
  VALUES ('u-1', '2026-10-21T00:00:00.000Z', 'r-1', 'gpt-4o', 10, 5, 0, 'none');
CREATE TABLE budget_marks (
  entity_id TEXT NOT NULL,
  scope TEXT NOT NULL,
  percent INTEGER NOT NULL,
  marked_at TEXT NOT NULL
);
INSERT INTO budget_marks VALUES ('agent-1:2026-10-21', 'agent_day', 100, '2026-10-21T10:00:00.000Z');
CREATE TABLE price_overrides (
  model_id TEXT PRIMARY KEY,
  input_per_1m REAL NOT NULL,
  output_per_1m REAL NOT NULL
);
INSERT INTO price_overrides VALUES ('gpt-4o', 3, 15);
`;

function layoutAt(home: string): HostFsLayoutPort {
  return {
    orgDbPath: (orgId: string) => join(home, 'orgs', orgId, 'org.db'),
    ensureOrgDir: (orgId: string) => {
      mkdirSync(join(home, 'orgs', orgId), { recursive: true });
    },
  } as HostFsLayoutPort;
}

function columnNames(sqlite: Database, table: string): string[] {
  const rows = sqlite.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return rows.map((row) => row.name);
}

function orgIds(sqlite: Database, table: string): string[] {
  const rows = sqlite.query(`SELECT org_id FROM ${table}`).all() as Array<{ org_id: string }>;
  return rows.map((row) => row.org_id);
}

describe('usage org_id migration', () => {
  let home: string;
  let layout: HostFsLayoutPort;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-usage-org-'));
    layout = layoutAt(home);
  });

  afterEach(async () => {
    await teardownOrgSqlite(layout, ORG_ID);
    rmSync(home, { recursive: true, force: true });
  });

  function writeLegacyDatabase(): void {
    layout.ensureOrgDir(ORG_ID);
    const legacy = new Database(layout.orgDbPath(ORG_ID), { create: true });
    legacy.exec(LEGACY_USAGE_SQL);
    legacy.close();
  }

  test('a legacy database gains org_id and the opening org backfill', () => {
    writeLegacyDatabase();
    const first = openOrgSqlite(layout, ORG_ID);

    for (const table of ['usage', 'budget_marks', 'price_overrides']) {
      expect(columnNames(first.sqlite, table)).toContain('org_id');
      expect(orgIds(first.sqlite, table)).toEqual([ORG_ID]);
    }
  });

  test('reopening a migrated database is a no-op', async () => {
    writeLegacyDatabase();
    const first = openOrgSqlite(layout, ORG_ID);
    const columns = columnNames(first.sqlite, 'usage');
    const ids = orgIds(first.sqlite, 'usage');
    await teardownOrgSqlite(layout, ORG_ID);

    const second = openOrgSqlite(layout, ORG_ID);

    expect(columnNames(second.sqlite, 'usage').filter((name) => name === 'org_id')).toHaveLength(1);
    expect(orgIds(second.sqlite, 'usage')).toEqual(ids);
    expect(columnNames(second.sqlite, 'usage')).toEqual(columns);
  });
});
