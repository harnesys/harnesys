import { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { openOrgSqlite, teardownOrgSqlite } from './org-sqlite-session.ts';

const ORG_ID = 'org-approvals-migration';

const LEGACY_APPROVALS_SQL = `
CREATE TABLE approvals (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  thread_id TEXT,
  interrupt_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  question TEXT NOT NULL,
  options TEXT NOT NULL,
  context TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending',
  decided_by TEXT,
  decided_at TEXT,
  decision_seq INTEGER NOT NULL DEFAULT 0,
  resume_state TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX approvals_run_interrupt
  ON approvals(run_id, interrupt_id)
  WHERE status <> 'superseded';
CREATE INDEX approvals_status ON approvals(status);
INSERT INTO approvals (id, run_id, agent_id, interrupt_id, kind, question, options, created_at)
  VALUES ('a-1', 'r-1', 'agent-1', 'perm/1/0', 'tool', 'allow?', '[]', '2026-01-01T00:00:00.000Z');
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

function indexColumns(sqlite: Database, name: string): string[] {
  const rows = sqlite.query(`PRAGMA index_info(${name})`).all() as Array<{ name: string }>;
  return rows.map((row) => row.name);
}

describe('approvals org_id migration', () => {
  let home: string;
  let layout: HostFsLayoutPort;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-approvals-org-'));
    layout = layoutAt(home);
  });

  afterEach(async () => {
    await teardownOrgSqlite(layout, ORG_ID);
    rmSync(home, { recursive: true, force: true });
  });

  function writeLegacyDatabase(): void {
    layout.ensureOrgDir(ORG_ID);
    const legacy = new Database(layout.orgDbPath(ORG_ID), { create: true });
    legacy.exec(LEGACY_APPROVALS_SQL);
    legacy.close();
  }

  test('a legacy database gains org_id, the backfill and org-scoped indexes', () => {
    writeLegacyDatabase();
    const handle = openOrgSqlite(layout, ORG_ID);
    expect(columnNames(handle.sqlite, 'approvals')).toContain('org_id');
    const row = handle.sqlite.query(`SELECT org_id FROM approvals WHERE id = 'a-1'`).get() as {
      org_id: string;
    } | null;
    expect(row?.org_id).toBe(ORG_ID);
    expect(indexColumns(handle.sqlite, 'approvals_run_interrupt')).toEqual([
      'org_id',
      'run_id',
      'interrupt_id',
    ]);
    expect(indexColumns(handle.sqlite, 'approvals_status')).toEqual(['org_id', 'status']);
  });

  test('reopening a migrated database is a no-op', async () => {
    writeLegacyDatabase();
    const first = openOrgSqlite(layout, ORG_ID);
    const columns = columnNames(first.sqlite, 'approvals');
    await teardownOrgSqlite(layout, ORG_ID);
    const second = openOrgSqlite(layout, ORG_ID);
    expect(
      columnNames(second.sqlite, 'approvals').filter((name) => name === 'org_id'),
    ).toHaveLength(1);
    expect(columnNames(second.sqlite, 'approvals')).toEqual(columns);
  });
});
