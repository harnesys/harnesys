import { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { openOrgSqlite, teardownOrgSqlite } from './org-sqlite-session.ts';

const ORG_ID = 'org-peripherals-migration';
const AT = '2026-01-01T00:00:00.000Z';

const LEGACY_PERIPHERAL_SQL = `
CREATE TABLE thread_agents (
  thread_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (thread_id, agent_id)
);
CREATE INDEX thread_agents_agent_idx ON thread_agents(agent_id);
INSERT INTO thread_agents (thread_id, agent_id, created_at)
  VALUES ('thread-1', 'agent-1', '${AT}');
CREATE TABLE attachments (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL,
  name TEXT NOT NULL,
  media_type TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'file',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  path TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX attachments_thread_idx ON attachments(thread_id);
INSERT INTO attachments (id, thread_id, name, media_type, created_at)
  VALUES ('attachment-1', 'thread-1', 'a.txt', 'text/plain', '${AT}');
CREATE TABLE thread_plans (
  org_id TEXT NOT NULL,
  thread_id TEXT NOT NULL,
  snapshot_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX thread_plans_thread_idx ON thread_plans(thread_id);
CREATE INDEX thread_plans_org_idx ON thread_plans(org_id);
INSERT INTO thread_plans (org_id, thread_id, updated_at)
  VALUES ('${ORG_ID}', 'thread-1', '${AT}');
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

describe('thread peripheral org_id migration', () => {
  let home: string;
  let layout: HostFsLayoutPort;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-thread-peripherals-migration-'));
    layout = layoutAt(home);
  });

  afterEach(async () => {
    await teardownOrgSqlite(layout, ORG_ID);
    rmSync(home, { recursive: true, force: true });
  });

  function writeLegacyDatabase(): void {
    layout.ensureOrgDir(ORG_ID);
    const legacy = new Database(layout.orgDbPath(ORG_ID), { create: true });
    legacy.exec(LEGACY_PERIPHERAL_SQL);
    legacy.close();
  }

  test('a legacy database gains org_id and org-prefixed indexes on open', () => {
    writeLegacyDatabase();
    const first = openOrgSqlite(layout, ORG_ID);

    expect(columnNames(first.sqlite, 'thread_agents')).toContain('org_id');
    expect(orgIds(first.sqlite, 'thread_agents')).toEqual([ORG_ID]);
    expect(indexColumns(first.sqlite, 'thread_agents_agent_idx')).toEqual(['org_id', 'agent_id']);

    expect(columnNames(first.sqlite, 'attachments')).toContain('org_id');
    expect(orgIds(first.sqlite, 'attachments')).toEqual([ORG_ID]);
    expect(indexColumns(first.sqlite, 'attachments_thread_idx')).toEqual(['org_id', 'thread_id']);

    expect(orgIds(first.sqlite, 'thread_plans')).toEqual([ORG_ID]);
    expect(indexColumns(first.sqlite, 'thread_plans_org_idx')).toEqual(['org_id']);
    expect(indexColumns(first.sqlite, 'thread_plans_thread_idx')).toEqual(['thread_id']);
  });

  test('reopening a migrated database is a no-op', async () => {
    writeLegacyDatabase();
    const first = openOrgSqlite(layout, ORG_ID);
    const columns = columnNames(first.sqlite, 'thread_agents');
    await teardownOrgSqlite(layout, ORG_ID);

    const second = openOrgSqlite(layout, ORG_ID);

    expect(columnNames(second.sqlite, 'thread_agents')).toEqual(columns);
    expect(orgIds(second.sqlite, 'thread_agents')).toEqual([ORG_ID]);
    expect(indexColumns(second.sqlite, 'attachments_thread_idx')).toEqual(['org_id', 'thread_id']);
  });
});
