import { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { openOrgSqlite, teardownOrgSqlite } from '../org-sqlite/org-sqlite-session.ts';

const ORG_ID = 'org-secrets-migration';

const LEGACY_SECRETS_SQL = `
CREATE TABLE secrets (
  key TEXT PRIMARY KEY NOT NULL,
  ciphertext BLOB NOT NULL,
  iv BLOB NOT NULL,
  tag BLOB NOT NULL,
  key_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
INSERT INTO secrets (key, ciphertext, iv, tag, key_version, created_at, updated_at)
  VALUES ('legacy', X'00', X'01', X'02', 1, '2024-01-01T00:00:00.000Z', '2024-01-01T00:00:00.000Z');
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

function orgIds(sqlite: Database): string[] {
  const rows = sqlite.query('SELECT org_id FROM secrets').all() as Array<{ org_id: string }>;
  return rows.map((row) => row.org_id);
}

describe('secrets org_id migration', () => {
  let home: string;
  let layout: HostFsLayoutPort;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-secrets-org-'));
    layout = layoutAt(home);
  });

  afterEach(async () => {
    await teardownOrgSqlite(layout, ORG_ID);
    rmSync(home, { recursive: true, force: true });
  });

  function writeLegacyDatabase(): void {
    layout.ensureOrgDir(ORG_ID);
    const legacy = new Database(layout.orgDbPath(ORG_ID), { create: true });
    legacy.exec(LEGACY_SECRETS_SQL);
    legacy.close();
  }

  test('a legacy database gains org_id and the opening org backfill', () => {
    writeLegacyDatabase();
    const first = openOrgSqlite(layout, ORG_ID);

    expect(columnNames(first.sqlite, 'secrets')).toContain('org_id');
    expect(orgIds(first.sqlite)).toEqual([ORG_ID]);
  });

  test('reopening a migrated database is a no-op', async () => {
    writeLegacyDatabase();
    const first = openOrgSqlite(layout, ORG_ID);
    const columns = columnNames(first.sqlite, 'secrets');
    const ids = orgIds(first.sqlite);
    await teardownOrgSqlite(layout, ORG_ID);

    const second = openOrgSqlite(layout, ORG_ID);

    expect(columnNames(second.sqlite, 'secrets').filter((name) => name === 'org_id')).toHaveLength(
      1,
    );
    expect(orgIds(second.sqlite)).toEqual(ids);
    expect(columnNames(second.sqlite, 'secrets')).toEqual(columns);
  });
});
