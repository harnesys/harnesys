import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'kysely';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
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

function orgDbBytes(path: string, orgId: string, name: string): Uint8Array {
  const sqlite = new Database(path, { create: true });
  ensureOrgSchema(
    (sql) => {
      sqlite.exec(sql);
    },
    (sql) => sqlite.query(sql).all() as { name: string }[],
  );
  sqlite
    .query('INSERT INTO orgs (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
    .run(orgId, name, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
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
    const bytes = orgDbBytes(join(home, 'import-source.db'), ORG_ID, 'Imported');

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
    unbindOrgTransactions();
    if (home) {
      rmSync(home, { recursive: true, force: true });
    }
  });

  async function setup(): Promise<void> {
    home = mkdtempSync(join(tmpdir(), 'harnesys-node-crud-'));
    layout = layoutAt(home);
    provider = new SqlitePersistenceProvider(layout);
    bindOrgTransactions(new OrgTransactionStore(provider, new RecordingLogger()));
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
      osSandboxAvailable: null,
    });
    expect((await repo.findByName(ORG_ID, 'Worker One'))?.id).toBe('worker-1');
    expect((await repo.findByTokenHash(ORG_ID, 'hash-1'))?.id).toBe('worker-1');

    await repo.updatePresence(ORG_ID, 'worker-1', {
      lastSeenAt: '2026-01-02T00:00:00.000Z',
      status: 'online',
      diskFreeBytes: 100,
      diskTotalBytes: 200,
      dockerAvailable: true,
      osSandboxAvailable: true,
    });
    expect(await repo.findById(ORG_ID, 'worker-1')).toMatchObject({
      status: 'online',
      lastSeenAt: '2026-01-02T00:00:00.000Z',
      diskFreeBytes: 100,
      diskTotalBytes: 200,
      dockerAvailable: true,
      osSandboxAvailable: true,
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

describe('NodeRepositoryAdapter promotion transfer', () => {
  let home = '';
  let layout: HostFsLayoutPort;
  let provider: SqlitePersistenceProvider;
  let repo: NodeRepositoryAdapter;

  afterEach(() => {
    unbindOrgTransactions();
    if (home) {
      invalidateOrgSqliteCache(layout, ORG_ID);
      rmSync(home, { recursive: true, force: true });
      home = '';
    }
  });

  async function setup(): Promise<void> {
    home = mkdtempSync(join(tmpdir(), 'harnesys-node-snapshot-'));
    layout = layoutAt(home);
    provider = new SqlitePersistenceProvider(layout);
    bindOrgTransactions(new OrgTransactionStore(provider, new RecordingLogger()));
    repo = new NodeRepositoryAdapter(layout, provider);
    const session = await provider.openOrg(ORG_ID);
    session.sqlite
      .query('INSERT INTO orgs (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run(ORG_ID, 'Acme', '2026-01-01', '2026-01-01');
  }

  test('exportDbBytes includes committed rows that still live in the WAL', async () => {
    await setup();
    await repo.insert(ORG_ID, {
      id: 'worker-1',
      name: 'Worker One',
      role: 'worker',
      tokenHash: 'hash-1',
      enrolledAt: '2026-01-01T00:00:00.000Z',
      status: 'online',
    });
    expect(existsSync(`${layout.orgDbPath(ORG_ID)}-wal`)).toBe(true);

    const snapshotPath = join(home, 'promotion.db');
    writeFileSync(snapshotPath, await repo.exportDbBytes(ORG_ID));

    const snapshot = new Database(snapshotPath, { readonly: true });
    try {
      expect(snapshot.query('PRAGMA integrity_check').all()).toEqual([{ integrity_check: 'ok' }]);
      expect(snapshot.query('SELECT id, name FROM orgs').all()).toEqual([
        { id: ORG_ID, name: 'Acme' },
      ]);
      expect(snapshot.query('SELECT id FROM nodes WHERE id = ?').get('worker-1')).toEqual({
        id: 'worker-1',
      });
    } finally {
      snapshot.close();
    }
    expect(existsSync(`${snapshotPath}-wal`)).toBe(false);
  });

  test('exportDbBytes snapshots committed rows while a write transaction is held', async () => {
    await setup();
    await repo.insert(ORG_ID, {
      id: 'committed-node',
      name: 'Committed',
      role: 'worker',
      tokenHash: 'hash-committed',
      enrolledAt: '2026-01-01T00:00:00.000Z',
      status: 'online',
    });
    expect((await repo.list(ORG_ID)).map((node) => node.id)).toEqual(['committed-node']);

    const transactions = new OrgTransactionStore(provider, new RecordingLogger());
    let release = (): void => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered = (): void => {};
    const enteredGate = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const held = transactions
      .runInTransaction(ORG_ID, async () => {
        const executor = transactionExecutorOf(ORG_ID);
        if (executor === undefined) {
          throw new Error('expected an active transaction');
        }
        await sql`
          INSERT INTO nodes (id, name, role, token_hash, last_seen_at, status, enrolled_at)
          VALUES (${'pending-node'}, ${'Pending'}, ${'worker'}, ${null}, ${null}, ${'offline'},
            ${'2026-01-01T00:00:00.000Z'})
        `.execute(executor);
        entered();
        await gate;
      })
      .catch((error: unknown) => {
        entered();
        throw error;
      });
    await enteredGate;

    const snapshotPath = join(home, 'held-transaction.db');
    try {
      writeFileSync(snapshotPath, await repo.exportDbBytes(ORG_ID));

      const snapshot = new Database(snapshotPath, { readonly: true });
      try {
        expect(snapshot.query('PRAGMA integrity_check').all()).toEqual([{ integrity_check: 'ok' }]);
        expect(snapshot.query('SELECT id FROM nodes ORDER BY id').all()).toEqual([
          { id: 'committed-node' },
        ]);
      } finally {
        snapshot.close();
      }
    } finally {
      release();
      await held;
    }

    expect((await repo.list(ORG_ID)).map((node) => node.id)).toEqual([
      'committed-node',
      'pending-node',
    ]);
  });

  test('importDbBytes rejects a snapshot that belongs to another org', async () => {
    await setup();
    const bytes = orgDbBytes(join(home, 'foreign.db'), 'another-org', 'Foreign');

    await expect(repo.importDbBytes(ORG_ID, bytes)).rejects.toThrow('belongs to org another-org');
    expect(existsSync(`${layout.orgDbPath(ORG_ID)}.promote-tmp`)).toBe(false);
  });
});
