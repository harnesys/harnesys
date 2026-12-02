import { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { type OrgSqliteHandle, openOrgSqlite, teardownOrgSqlite } from './org-sqlite-session.ts';
import { runsTable, threadsTable } from './schema/index.ts';

const ORG_ID = 'org-run-path-migration';
const AT = '2026-01-01T00:00:00.000Z';
const RUN_PATH_TABLES = ['runs', 'run_events', 'event_claims'] as const;

const LEGACY_RUN_PATH_SQL = `
CREATE TABLE runs (
  run_id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL,
  agent_id TEXT,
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
  started_by_user_id TEXT,
  via TEXT NOT NULL DEFAULT 'direct',
  on_node_id TEXT,
  environment TEXT,
  purpose TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE run_events (
  thread_id TEXT NOT NULL,
  thread_seq INTEGER NOT NULL,
  run_id TEXT,
  seq INTEGER,
  type TEXT NOT NULL,
  timestamp INTEGER NOT NULL,
  metadata TEXT,
  client_event_id TEXT,
  conversational INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (thread_id, thread_seq)
);
CREATE TABLE event_claims (
  run_id TEXT PRIMARY KEY NOT NULL,
  node_id TEXT NOT NULL,
  lease_epoch INTEGER NOT NULL DEFAULT 0,
  lease_until TEXT NOT NULL,
  token TEXT NOT NULL,
  done_at TEXT
);
INSERT INTO runs (run_id, thread_id, agent_name, status, created_at, updated_at)
  VALUES ('run-1', 'thread-1', 'agent', 'queued', '${AT}', '${AT}');
INSERT INTO run_events (thread_id, thread_seq, run_id, seq, type, timestamp)
  VALUES ('thread-1', 1, 'run-1', 1, 'user', 0);
INSERT INTO event_claims (run_id, node_id, lease_until, token)
  VALUES ('run-1', 'node-1', '${AT}', 'token-1');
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

function indexColumns(sqlite: Database, index: string): string[] {
  const rows = sqlite.query(`PRAGMA index_info(${index})`).all() as Array<{ name: string }>;
  return rows.map((row) => row.name);
}

function orgIds(sqlite: Database, table: string): string[] {
  const rows = sqlite.query(`SELECT org_id FROM ${table}`).all() as Array<{ org_id: string }>;
  return rows.map((row) => row.org_id);
}

function rowCount(sqlite: Database, table: string): number {
  const row = sqlite.query(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number };
  return row.count;
}

describe('run path org_id migration', () => {
  let home: string;
  let layout: HostFsLayoutPort;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-run-path-org-'));
    layout = layoutAt(home);
  });

  afterEach(async () => {
    await teardownOrgSqlite(layout, ORG_ID);
    rmSync(home, { recursive: true, force: true });
  });

  function writeLegacyDatabase(): void {
    layout.ensureOrgDir(ORG_ID);
    const legacy = new Database(layout.orgDbPath(ORG_ID), { create: true });
    legacy.exec(LEGACY_RUN_PATH_SQL);
    legacy.close();
  }

  test('a legacy database gains org_id and backfills every run-path row on open', () => {
    writeLegacyDatabase();
    const first = openOrgSqlite(layout, ORG_ID);
    for (const table of RUN_PATH_TABLES) {
      expect(columnNames(first.sqlite, table)).toContain('org_id');
      expect(orgIds(first.sqlite, table)).toEqual([ORG_ID]);
    }
    expect(indexColumns(first.sqlite, 'runs_claim_idx')).toEqual([
      'org_id',
      'status',
      'created_at',
    ]);
    expect(indexColumns(first.sqlite, 'event_claims_node_idx')).toEqual([
      'org_id',
      'node_id',
      'lease_until',
    ]);
  });

  test('reopening a migrated database is a no-op', async () => {
    writeLegacyDatabase();
    const first = openOrgSqlite(layout, ORG_ID);
    const counts = RUN_PATH_TABLES.map((table) => ({
      table,
      count: rowCount(first.sqlite, table),
    }));
    await teardownOrgSqlite(layout, ORG_ID);

    const second = openOrgSqlite(layout, ORG_ID);

    for (const { table, count } of counts) {
      expect(rowCount(second.sqlite, table)).toBe(count);
      expect(orgIds(second.sqlite, table)).toEqual([ORG_ID]);
      expect(columnNames(second.sqlite, table).filter((name) => name === 'org_id')).toHaveLength(1);
    }
  });

  test('a fresh database creates the run path with org_id and accepts scoped rows', () => {
    const handle: OrgSqliteHandle = openOrgSqlite(layout, ORG_ID);
    for (const table of RUN_PATH_TABLES) {
      expect(columnNames(handle.sqlite, table)).toContain('org_id');
    }
    handle.db
      .insert(threadsTable)
      .values({
        id: 'thread-1',
        orgId: ORG_ID,
        title: 'thread',
        createdAt: AT,
        updatedAt: AT,
        lastReadAt: AT,
      })
      .run();
    handle.db
      .insert(runsTable)
      .values({
        runId: 'run-1',
        orgId: ORG_ID,
        threadId: 'thread-1',
        agentName: 'agent',
        status: 'queued',
        createdAt: AT,
        updatedAt: AT,
      })
      .run();

    expect(orgIds(handle.sqlite, 'runs')).toEqual([ORG_ID]);
  });
});
