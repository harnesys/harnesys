import { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql, Transaction } from 'kysely';
import { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import { BareOrgWriteException } from '../../../domain/persistence/transaction.error.ts';
import { writeExecutorFor } from '../../org-sqlite/org-executor.ts';
import {
  kyselyExecutorFor,
  openOrgSqlite,
  teardownOrgSqlite,
} from '../../org-sqlite/org-sqlite-session.ts';
import {
  captureError,
  countInFile,
  createOrgTransactionHarness,
  deferred,
  expectErrorCode,
  insertRow,
  type OrgTransactionHarness,
} from '../transaction/org-transaction.fixture.ts';
import { SqlitePersistenceProvider } from './sqlite-persistence-provider.ts';

const ORG_ID = 'org-a';

describe('org executors during a held SQLite transaction', () => {
  let harness: OrgTransactionHarness;

  beforeEach(async () => {
    harness = await createOrgTransactionHarness([ORG_ID]);
  });

  afterEach(() => {
    harness.dispose();
  });

  test('a root read outside the scope uses the reader and sees only the committed state', async () => {
    insertRow(harness.sessionOf(ORG_ID).db, 'committed');
    const entered = deferred();
    const release = deferred();
    const holding = harness.store.runInTransaction(ORG_ID, async () => {
      insertRow(harness.sessionOf(ORG_ID).db, 'pending');
      entered.resolve();
      await release.promise;
    });
    await entered.promise;

    const session = await harness.provider.openOrg(ORG_ID);
    const reader = kyselyExecutorFor(ORG_ID, session);
    const rows = await sql<{ value: string }>`
      SELECT value FROM tx_probe WHERE value = ${'pending'}
    `.execute(reader);

    expect(reader).not.toBeInstanceOf(Transaction);
    expect(rows.rows).toEqual([]);
    expect(countInFile(harness.probePath(ORG_ID))).toBe(1);
    release.resolve();
    await holding;
    expect(countInFile(harness.probePath(ORG_ID))).toBe(2);
  });

  test('a root write outside any unit of work is rejected, held or idle', async () => {
    const entered = deferred();
    const release = deferred();
    const holding = harness.store.runInTransaction(ORG_ID, async () => {
      entered.resolve();
      await release.promise;
    });
    await entered.promise;

    const error = captureError(() => writeExecutorFor(ORG_ID));

    expect(error).toBeInstanceOf(BareOrgWriteException);
    expectErrorCode(error, 'BARE_ORG_WRITE');
    release.resolve();
    await holding;
    const idle = captureError(() => writeExecutorFor(ORG_ID));
    expect(idle).toBeInstanceOf(BareOrgWriteException);
    expectErrorCode(idle, 'BARE_ORG_WRITE');
  });

  test('the busy error names the label of the transaction holding the org', async () => {
    const entered = deferred();
    const release = deferred();
    const holding = harness.store.runInTransaction(
      ORG_ID,
      async () => {
        entered.resolve();
        await release.promise;
      },
      'append run events for run run-1',
    );
    await entered.promise;

    const error = captureError(() => openOrgSqlite(harness.layout, ORG_ID));

    expect(error?.constructor.name).toBe('ConcurrentOrgTransactionException');
    expect((error as Error).message).toContain('append run events for run run-1');
    release.resolve();
    await holding;
  });

  test('a write inside the owning scope goes to the transaction', async () => {
    let inside: unknown;
    await harness.store.runInTransaction(ORG_ID, async () => {
      await harness.provider.openOrg(ORG_ID);
      inside = writeExecutorFor(ORG_ID);
    });

    expect(inside).toBeInstanceOf(Transaction);
    const outside = captureError(() => writeExecutorFor(ORG_ID));
    expect(outside).toBeInstanceOf(BareOrgWriteException);
  });
});

function fullSqliteLayoutAt(home: string): HostFsLayoutPort {
  return {
    ensureHome: () => {
      mkdirSync(home, { recursive: true });
    },
    identityDbPath: () => join(home, 'identity.db'),
    machineDbPath: () => join(home, 'machine.db'),
    orgDbPath: (orgId: string) => join(home, 'orgs', orgId, 'org.db'),
    ensureOrgDir: (orgId: string) => {
      mkdirSync(join(home, 'orgs', orgId), { recursive: true });
    },
  } as HostFsLayoutPort;
}

describe('SqlitePersistenceProvider.onModuleDestroy', () => {
  let home: string;
  let layout: HostFsLayoutPort;
  let provider: SqlitePersistenceProvider;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-sqlite-provider-destroy-'));
    layout = fullSqliteLayoutAt(home);
    provider = new SqlitePersistenceProvider(layout);
  });

  afterEach(async () => {
    await provider.onModuleDestroy();
    rmSync(home, { recursive: true, force: true });
  });

  test('checkpoints WAL and closes identity, machine, and org handles cleanly and idempotently', async () => {
    const identity = await provider.openIdentity();
    const machine = await provider.openMachine();
    const orgA = await provider.openOrg('org-a');
    const orgB = await provider.openOrg('org-b');

    await identity.kysely
      .insertInto('users')
      .values({
        id: 'user-1',
        login: 'owner',
        name: 'Owner',
        avatar: null,
        color: null,
        password_hash: 'hash',
        is_host_admin: 1,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      })
      .execute();

    await machine.kysely
      .insertInto('eula_consents')
      .values({ id: 'consent-1', accepted_at: '2026-01-01T00:00:00.000Z' })
      .execute();

    orgA.sqlite
      .query(
        'INSERT INTO orgs (id, name, created_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name',
      )
      .run('org-a', 'Org A', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
    orgB.sqlite
      .query(
        'INSERT INTO orgs (id, name, created_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name',
      )
      .run('org-b', 'Org B', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');

    // Touch the lazy reader so onModuleDestroy must close both writer and reader cleanly.
    const readerRows = await sql<{ name: string }>`SELECT name FROM orgs`.execute(
      orgA.kyselyReader,
    );
    expect(readerRows.rows).toEqual([{ name: 'Org A' }]);

    await provider.onModuleDestroy();
    // Second call must be an idempotent no-op.
    await provider.onModuleDestroy();

    expect(() => orgA.sqlite.query('SELECT 1').get()).toThrow();
    expect(() => orgB.sqlite.query('SELECT 1').get()).toThrow();
    await expect(identity.kysely.selectFrom('users').selectAll().execute()).rejects.toThrow();
    await expect(
      machine.kysely.selectFrom('eula_consents').selectAll().execute(),
    ).rejects.toThrow();

    expect(existsSync(`${layout.orgDbPath('org-a')}-wal`)).toBe(false);
    expect(existsSync(`${layout.orgDbPath('org-b')}-wal`)).toBe(false);
    const identityWal = `${layout.identityDbPath()}-wal`;
    const machineWal = `${layout.machineDbPath()}-wal`;
    if (existsSync(identityWal)) {
      expect(statSync(identityWal).size).toBe(0);
    }
    if (existsSync(machineWal)) {
      expect(statSync(machineWal).size).toBe(0);
    }

    // Reopen existing files without creating new ones to verify WAL checkpoint persisted every write.
    const verifyIdentity = new Database(layout.identityDbPath(), {
      readwrite: true,
      create: false,
    });
    const verifyMachine = new Database(layout.machineDbPath(), { readwrite: true, create: false });
    const verifyOrgA = new Database(layout.orgDbPath('org-a'), { readwrite: true, create: false });
    const verifyOrgB = new Database(layout.orgDbPath('org-b'), { readwrite: true, create: false });
    try {
      expect(verifyIdentity.query('PRAGMA integrity_check').get()).toEqual({
        integrity_check: 'ok',
      });
      expect(verifyMachine.query('PRAGMA integrity_check').get()).toEqual({
        integrity_check: 'ok',
      });
      expect(verifyOrgA.query('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' });
      expect(verifyOrgB.query('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' });
      expect(verifyIdentity.query('SELECT login FROM users WHERE id = ?').get('user-1')).toEqual({
        login: 'owner',
      });
      expect(
        verifyMachine.query('SELECT id FROM eula_consents WHERE id = ?').get('consent-1'),
      ).toEqual({
        id: 'consent-1',
      });
      expect(verifyOrgA.query('SELECT name FROM orgs WHERE id = ?').get('org-a')).toEqual({
        name: 'Org A',
      });
      expect(verifyOrgB.query('SELECT name FROM orgs WHERE id = ?').get('org-b')).toEqual({
        name: 'Org B',
      });
    } finally {
      verifyIdentity.close();
      verifyMachine.close();
      verifyOrgA.close();
      verifyOrgB.close();
    }
  });

  test('is a safe no-op before any database is opened', async () => {
    await provider.onModuleDestroy();

    expect(existsSync(layout.identityDbPath())).toBe(false);
    expect(existsSync(layout.machineDbPath())).toBe(false);
  });

  test('succeeds when an org was already torn down before module destroy', async () => {
    await provider.openOrg('org-torn-down');
    await teardownOrgSqlite(layout, 'org-torn-down');

    await provider.onModuleDestroy();
  });
});
