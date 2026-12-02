import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { NodeRepositoryAdapter } from './node-repository.adapter.ts';
import { ensureOrgSchema } from './org-sql-ensure.ts';
import {
  invalidateOrgSqliteCache,
  type OrgSqliteHandle,
  openOrgSqlite,
  teardownOrgSqlite,
} from './org-sqlite-session.ts';

const ORG_ID = 'org-import';

function layoutAt(home: string): HostFsLayoutPort {
  return {
    orgDbPath: (orgId: string) => join(home, 'orgs', orgId, 'org.db'),
    orgDir: (orgId: string) => join(home, 'orgs', orgId),
    ensureOrgDir: (orgId: string) => {
      mkdirSync(join(home, 'orgs', orgId), { recursive: true });
    },
  } as HostFsLayoutPort;
}

function importedDbBytes(home: string, name: string): Uint8Array {
  const path = join(home, 'import-source.db');
  const sqlite = new Database(path, { create: true });
  ensureOrgSchema(
    (sql) => {
      sqlite.exec(sql);
    },
    (sql) => sqlite.query(sql).all() as { name: string }[],
  );
  sqlite
    .query('INSERT INTO orgs (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
    .run(ORG_ID, name, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
  sqlite.close();
  return new Uint8Array(readFileSync(path));
}

describe('NodeRepositoryAdapter import', () => {
  let home = '';
  let layout: HostFsLayoutPort;
  let handle: OrgSqliteHandle | undefined;

  afterEach(() => {
    if (home) {
      invalidateOrgSqliteCache(layout, ORG_ID);
    }
    handle = undefined;
    if (home) {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test('replaces the database only after the old handle is closed', async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-node-import-'));
    layout = layoutAt(home);
    const repo = new NodeRepositoryAdapter(layout);
    handle = openOrgSqlite(layout, ORG_ID);
    const stale = handle;
    const bytes = importedDbBytes(home, 'Imported');

    await teardownOrgSqlite(layout, ORG_ID);
    repo.importDbBytes(ORG_ID, bytes);

    expect(() => stale.sqlite.query('SELECT 1 AS value').get()).toThrow();
    expect(repo.readOrgName(ORG_ID)).toBe('Imported');
    const reopened = openOrgSqlite(layout, ORG_ID);
    expect(reopened).not.toBe(stale);
    expect(reopened.sqlite.query('SELECT name FROM orgs').get()).toEqual({ name: 'Imported' });
  });
});
