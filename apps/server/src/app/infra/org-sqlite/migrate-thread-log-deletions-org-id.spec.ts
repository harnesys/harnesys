import { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { openOrgSqlite, teardownOrgSqlite } from './org-sqlite-session.ts';

const ORG_ID = 'org-log-deletions-migration';

const LEGACY_LOG_DELETIONS_SQL = `
CREATE TABLE thread_log_deletions (
  thread_id TEXT NOT NULL,
  from_thread_seq INTEGER NOT NULL,
  to_thread_seq INTEGER NOT NULL,
  deleted_at INTEGER NOT NULL,
  PRIMARY KEY (thread_id, from_thread_seq)
);
CREATE INDEX thread_log_deletions_thread_idx ON thread_log_deletions(thread_id);
INSERT INTO thread_log_deletions (thread_id, from_thread_seq, to_thread_seq, deleted_at)
  VALUES ('thread-1', 1, 2, 1700000000000);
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

function orgIds(sqlite: Database): string[] {
  const rows = sqlite.query('SELECT org_id FROM thread_log_deletions').all() as Array<{
    org_id: string;
  }>;
  return rows.map((row) => row.org_id);
}

describe('thread log deletions org_id migration', () => {
  let home: string;
  let layout: HostFsLayoutPort;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-log-deletions-org-'));
    layout = layoutAt(home);
  });

  afterEach(async () => {
    await teardownOrgSqlite(layout, ORG_ID);
    rmSync(home, { recursive: true, force: true });
  });

  function writeLegacyDatabase(): void {
    layout.ensureOrgDir(ORG_ID);
    const legacy = new Database(layout.orgDbPath(ORG_ID), { create: true });
    legacy.exec(LEGACY_LOG_DELETIONS_SQL);
    legacy.close();
  }

  test('a legacy database gains org_id and the org-prefixed index on open', () => {
    writeLegacyDatabase();
    const first = openOrgSqlite(layout, ORG_ID);

    expect(columnNames(first.sqlite, 'thread_log_deletions')).toContain('org_id');
    expect(orgIds(first.sqlite)).toEqual([ORG_ID]);
    expect(indexColumns(first.sqlite, 'thread_log_deletions_thread_idx')).toEqual([
      'org_id',
      'thread_id',
    ]);
  });

  test('reopening a migrated database is a no-op', async () => {
    writeLegacyDatabase();
    const first = openOrgSqlite(layout, ORG_ID);
    const columns = columnNames(first.sqlite, 'thread_log_deletions');
    const ids = orgIds(first.sqlite);
    await teardownOrgSqlite(layout, ORG_ID);

    const second = openOrgSqlite(layout, ORG_ID);

    expect(
      columnNames(second.sqlite, 'thread_log_deletions').filter((name) => name === 'org_id'),
    ).toHaveLength(1);
    expect(orgIds(second.sqlite)).toEqual(ids);
    expect(columnNames(second.sqlite, 'thread_log_deletions')).toEqual(columns);
  });
});
