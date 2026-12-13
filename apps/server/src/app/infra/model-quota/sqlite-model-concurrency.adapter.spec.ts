import { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'kysely';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { MODEL_CONCURRENCY_OWNER_MIGRATION_VERSION } from '../org-sqlite/org-migrations.model-concurrency-owner.ts';
import { runOrgMigrations } from '../org-sqlite/org-migrations.ts';
import { ensureOrgSchema } from '../org-sqlite/org-sql-ensure.ts';
import {
  invalidateOrgSqliteCache,
  openOrgSqlite,
  teardownOrgSqlite,
} from '../org-sqlite/org-sqlite-session.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { SqliteModelConcurrencyFactory } from './model-concurrency-factory.adapter.ts';
import { MODEL_CONCURRENCY_OWNER_ID } from './model-concurrency-owner.ts';

const ORG_ID = 'org-concurrency';
const FOREIGN_OWNER_ID = 'dead-process';

const MODEL_COUNTERS = {
  providerKey: 'openrouter',
  providerLimit: 4,
  modelKey: 'openrouter:gpt',
  modelLimit: 1,
};

function layoutAt(home: string): HostFsLayoutPort {
  return {
    orgDbPath: (orgId: string) => join(home, 'orgs', orgId, 'org.db'),
    orgDir: (orgId: string) => join(home, 'orgs', orgId),
    ensureOrgDir: (orgId: string) => {
      mkdirSync(join(home, 'orgs', orgId), { recursive: true });
    },
  } as HostFsLayoutPort;
}

describe('SqliteModelConcurrency', () => {
  let home = '';
  let layout: HostFsLayoutPort;
  let provider: SqlitePersistenceProvider;
  let transactions: OrgTransactionStore;
  let factory: SqliteModelConcurrencyFactory;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-concurrency-'));
    layout = layoutAt(home);
    provider = new SqlitePersistenceProvider(layout);
    transactions = new OrgTransactionStore(provider, new RecordingLogger());
    factory = new SqliteModelConcurrencyFactory(layout, provider, transactions);
  });

  afterEach(() => {
    if (home) {
      invalidateOrgSqliteCache(layout, ORG_ID);
      rmSync(home, { recursive: true, force: true });
    }
  });

  test('admits one lease per model, blocks the next and frees the slot on release', async () => {
    const store = factory.forOrg(ORG_ID);
    const first = await store.acquire(MODEL_COUNTERS);
    expect(first.kind).toBe('granted');
    expect(await store.acquire(MODEL_COUNTERS)).toEqual({ kind: 'blocked', blockedBy: 'model' });
    expect(await store.acquire({ ...MODEL_COUNTERS, modelKey: 'openrouter:other' })).toMatchObject({
      kind: 'granted',
    });
    expect(leaseRows(layout)).toHaveLength(2);

    if (first.kind === 'granted') {
      await store.release(first.leaseId);
    }
    expect(await store.acquire({ ...MODEL_COUNTERS, modelKey: 'openrouter:other' })).toEqual({
      kind: 'blocked',
      blockedBy: 'model',
    });
    expect(await store.acquire(MODEL_COUNTERS)).toMatchObject({ kind: 'granted' });
    expect(leaseRows(layout)).toHaveLength(2);
  });

  test('writes the process owner id on every lease row', async () => {
    const store = factory.forOrg(ORG_ID);
    const admission = await store.acquire(MODEL_COUNTERS);
    expect(admission.kind).toBe('granted');
    const rows = leaseRows(layout);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.org_id).toBe(ORG_ID);
    expect(rows[0]?.owner_id).toBe(MODEL_CONCURRENCY_OWNER_ID);
  });

  test('prunes rows from a dead process at load and hydrates live own rows', async () => {
    const future = new Date(Date.now() + 60_000).toISOString();
    await seedLease('foreign-live', FOREIGN_OWNER_ID, future);
    await seedLease('own-live', MODEL_CONCURRENCY_OWNER_ID, future);

    const store = factory.forOrg(ORG_ID);
    expect(await store.snapshot()).toEqual({
      provider: new Map([['openrouter', 1]]),
      model: new Map([['openrouter:gpt', 1]]),
    });
    expect(leaseRows(layout).map((row) => row.lease_id)).toEqual(['own-live']);

    expect(await store.acquire(MODEL_COUNTERS)).toEqual({ kind: 'blocked', blockedBy: 'model' });
    await store.release('own-live');
    expect(leaseRows(layout)).toHaveLength(0);
    expect(await store.acquire(MODEL_COUNTERS)).toMatchObject({ kind: 'granted' });
  });

  test('prunes expired own rows at load', async () => {
    const future = new Date(Date.now() + 60_000).toISOString();
    const past = new Date(Date.now() - 1_000).toISOString();
    await seedLease('own-live', MODEL_CONCURRENCY_OWNER_ID, future);
    await seedLease('own-expired', MODEL_CONCURRENCY_OWNER_ID, past);

    const store = factory.forOrg(ORG_ID);
    expect(await store.snapshot()).toEqual({
      provider: new Map([['openrouter', 1]]),
      model: new Map([['openrouter:gpt', 1]]),
    });
    expect(leaseRows(layout).map((row) => row.lease_id)).toEqual(['own-live']);
  });

  test('rehydrates live own rows after teardown and counts them', async () => {
    const store = factory.forOrg(ORG_ID);
    const admission = await store.acquire(MODEL_COUNTERS);
    if (admission.kind !== 'granted') {
      throw new Error('expected a granted lease');
    }
    const leaseId = admission.leaseId;

    await teardownOrgSqlite(layout, ORG_ID, () => {});
    await expect(store.acquire(MODEL_COUNTERS)).rejects.toThrow();

    const fresh = factory.forOrg(ORG_ID);
    expect(fresh).not.toBe(store);
    expect(await fresh.snapshot()).toEqual({
      provider: new Map([['openrouter', 1]]),
      model: new Map([['openrouter:gpt', 1]]),
    });
    expect(await fresh.acquire(MODEL_COUNTERS)).toEqual({ kind: 'blocked', blockedBy: 'model' });
    await fresh.release(leaseId);
    expect(leaseRows(layout)).toHaveLength(0);
  });

  test('upgrade from a recorded 0075 database without owner_id adds the column', () => {
    const sqlite = new Database(':memory:');
    try {
      ensureOrgSchema((statement) => sqlite.exec(statement));
      runOrgMigrations(sqlite, ORG_ID);
      sqlite.run(
        `INSERT INTO model_concurrency_leases
           (org_id, lease_id, provider_key, model_key, expires_at)
         VALUES ('org-legacy', 'legacy-lease', 'openrouter', 'openrouter:gpt', ?)`,
        [new Date(Date.now() + 60_000).toISOString()],
      );
      sqlite.exec('ALTER TABLE model_concurrency_leases DROP COLUMN owner_id');
      sqlite.run('DELETE FROM org_schema_migrations WHERE version = ?', [
        MODEL_CONCURRENCY_OWNER_MIGRATION_VERSION,
      ]);
      expect(columnsOf(sqlite)).not.toContain('owner_id');

      runOrgMigrations(sqlite, ORG_ID);

      expect(columnsOf(sqlite)).toContain('owner_id');
      expect(
        sqlite
          .query('SELECT owner_id FROM model_concurrency_leases WHERE lease_id = ?')
          .get('legacy-lease'),
      ).toEqual({ owner_id: '' });
      expect(
        sqlite
          .query('SELECT version FROM org_schema_migrations WHERE version = ?')
          .get(MODEL_CONCURRENCY_OWNER_MIGRATION_VERSION),
      ).toEqual({ version: MODEL_CONCURRENCY_OWNER_MIGRATION_VERSION });
    } finally {
      sqlite.close();
    }
  });

  async function seedLease(leaseId: string, ownerId: string, expiresAt: string): Promise<void> {
    await transactions.runInTransaction(ORG_ID, async () => {
      await provider.openOrg(ORG_ID);
      await sql`
        INSERT INTO model_concurrency_leases (org_id, owner_id, lease_id, provider_key, model_key, expires_at)
        VALUES (${ORG_ID}, ${ownerId}, ${leaseId}, 'openrouter', 'openrouter:gpt', ${expiresAt})
      `.execute(writeExecutorFor(ORG_ID));
    });
  }
});

function leaseRows(
  layout: HostFsLayoutPort,
): Array<{ org_id: string; owner_id: string; lease_id: string; expires_at: string }> {
  return openOrgSqlite(layout, ORG_ID)
    .sqlite.query(
      'SELECT org_id, owner_id, lease_id, expires_at FROM model_concurrency_leases ORDER BY lease_id',
    )
    .all() as Array<{
    org_id: string;
    owner_id: string;
    lease_id: string;
    expires_at: string;
  }>;
}

function columnsOf(sqlite: Database): string[] {
  return (
    sqlite.query('PRAGMA table_info(model_concurrency_leases)').all() as Array<{
      name: string;
    }>
  ).map((row) => row.name);
}
