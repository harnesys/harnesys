import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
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
    const provider = new SqlitePersistenceProvider(layout);
    const repo = new NodeRepositoryAdapter(layout, provider);
    handle = openOrgSqlite(layout, ORG_ID);
    const stale = handle;
    const bytes = importedDbBytes(home, 'Imported');

    await teardownOrgSqlite(layout, ORG_ID);
    await repo.importDbBytes(ORG_ID, bytes);

    expect(() => stale.sqlite.query('SELECT 1 AS value').get()).toThrow();
    expect(await repo.readOrgName(ORG_ID)).toBe('Imported');
    const reopened = openOrgSqlite(layout, ORG_ID);
    expect(reopened).not.toBe(stale);
    expect(reopened.sqlite.query('SELECT name FROM orgs').get()).toEqual({ name: 'Imported' });
  });
});

describe('NodeRepositoryAdapter SQLite CRUD and presence', () => {
  let home = '';
  let layout: HostFsLayoutPort;
  let provider: SqlitePersistenceProvider;
  let repo: NodeRepositoryAdapter;

  afterEach(() => {
    if (home) {
      rmSync(home, { recursive: true, force: true });
    }
  });

  async function setup(): Promise<void> {
    home = mkdtempSync(join(tmpdir(), 'harnesys-node-crud-'));
    layout = layoutAt(home);
    provider = new SqlitePersistenceProvider(layout);
    repo = new NodeRepositoryAdapter(layout, provider);
  }

  test('inserts, reads, updates presence, lists and reads the org name', async () => {
    await setup();
    const session = await provider.openOrg(ORG_ID);
    session.sqlite
      .query('INSERT INTO orgs (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run(ORG_ID, 'Acme', '2026-01-01', '2026-01-01');

    await repo.insert(ORG_ID, {
      id: 'worker-1',
      name: 'Worker One',
      role: 'worker',
      tokenHash: 'hash-1',
      enrolledAt: '2026-01-01T00:00:00.000Z',
      status: 'offline',
      lastSeenAt: null,
    });
    expect(await repo.findById(ORG_ID, 'worker-1')).toMatchObject({
      id: 'worker-1',
      name: 'Worker One',
      role: 'worker',
      tokenHash: 'hash-1',
      status: 'offline',
      diskFreeBytes: null,
      dockerAvailable: null,
    });
    expect((await repo.findByName(ORG_ID, 'Worker One'))?.id).toBe('worker-1');
    expect((await repo.findByTokenHash(ORG_ID, 'hash-1'))?.id).toBe('worker-1');

    await repo.updatePresence(ORG_ID, 'worker-1', {
      lastSeenAt: '2026-01-02T00:00:00.000Z',
      status: 'online',
      diskFreeBytes: 100,
      diskTotalBytes: 200,
      dockerAvailable: true,
    });
    expect(await repo.findById(ORG_ID, 'worker-1')).toMatchObject({
      status: 'online',
      lastSeenAt: '2026-01-02T00:00:00.000Z',
      diskFreeBytes: 100,
      diskTotalBytes: 200,
      dockerAvailable: true,
    });

    await repo.setStatus(ORG_ID, 'worker-1', 'draining');
    expect((await repo.findById(ORG_ID, 'worker-1'))?.status).toBe('draining');
    await repo.updateRoleAndToken(ORG_ID, 'worker-1', { role: 'worker', tokenHash: 'hash-2' });
    expect((await repo.findByTokenHash(ORG_ID, 'hash-2'))?.id).toBe('worker-1');
    expect((await repo.list(ORG_ID)).map((row) => row.id)).toEqual(['worker-1']);
    expect(await repo.readOrgName(ORG_ID)).toBe('Acme');

    await repo.remove(ORG_ID, 'worker-1');
    expect(await repo.findById(ORG_ID, 'worker-1')).toBeNull();
  });

  test('the same node id and name stay isolated between orgs', async () => {
    await setup();
    const otherOrg = 'org-other';
    await repo.insert(ORG_ID, {
      id: 'node-shared',
      name: 'Shared',
      role: 'worker',
      tokenHash: 'hash-a',
      enrolledAt: '2026-01-01T00:00:00.000Z',
    });
    await repo.insert(otherOrg, {
      id: 'node-shared',
      name: 'Shared',
      role: 'relay',
      tokenHash: 'hash-b',
      enrolledAt: '2026-01-01T00:00:00.000Z',
    });

    expect((await repo.findById(ORG_ID, 'node-shared'))?.role).toBe('worker');
    expect((await repo.findById(otherOrg, 'node-shared'))?.role).toBe('relay');
    await repo.setStatus(otherOrg, 'node-shared', 'online');
    expect((await repo.findById(ORG_ID, 'node-shared'))?.status).toBe('offline');
    await repo.remove(otherOrg, 'node-shared');
    expect(await repo.findById(ORG_ID, 'node-shared')).not.toBeNull();
  });
});
