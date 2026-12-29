import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'kysely';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import {
  invalidateOrgSqliteCache,
  openOrgSqlite,
  teardownOrgSqlite,
} from '../org-sqlite/org-sqlite-session.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { SqliteModelQuotaFactory } from './model-quota-factory.adapter.ts';

const ORG_ID = 'org-quota';

function layoutAt(home: string): HostFsLayoutPort {
  return {
    orgDbPath: (orgId: string) => join(home, 'orgs', orgId, 'org.db'),
    orgDir: (orgId: string) => join(home, 'orgs', orgId),
    ensureOrgDir: (orgId: string) => {
      mkdirSync(join(home, 'orgs', orgId), { recursive: true });
    },
  } as HostFsLayoutPort;
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve = (): void => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('SqliteModelQuota', () => {
  let home = '';
  let layout: HostFsLayoutPort;
  let provider: SqlitePersistenceProvider;
  let transactions: OrgTransactionStore;
  let factory: SqliteModelQuotaFactory;

  beforeEach(() => {
    // Freeze inside a minute window so quota admits cannot straddle a minute boundary.
    setSystemTime(new Date('2026-12-30T12:00:30.000Z'));
    home = mkdtempSync(join(tmpdir(), 'harnesys-quota-'));
    layout = layoutAt(home);
    provider = new SqlitePersistenceProvider(layout);
    transactions = new OrgTransactionStore(provider, new RecordingLogger());
    factory = new SqliteModelQuotaFactory(layout, provider, transactions);
  });

  afterEach(() => {
    setSystemTime();
    if (home) {
      invalidateOrgSqliteCache(layout, ORG_ID);
      rmSync(home, { recursive: true, force: true });
    }
  });

  test('evicts the cached quota so a stale handle cannot write and a new one reopens', async () => {
    const quota = factory.forOrg(ORG_ID);

    expect((await quota.admit('model-1', { rpm: 10 }, 5)).granted).toBe(true);
    expect(factory.forOrg(ORG_ID)).toBe(quota);

    await teardownOrgSqlite(layout, ORG_ID, () => {
      rmSync(layout.orgDir(ORG_ID), { recursive: true, force: true });
    });

    await expect(quota.admit('model-1', { rpm: 10 }, 5)).rejects.toThrow();
    const fresh = factory.forOrg(ORG_ID);
    expect(fresh).not.toBe(quota);
    expect((await fresh.admit('model-2', { rpm: 10 }, 5)).granted).toBe(true);
    const rows = openOrgSqlite(layout, ORG_ID)
      .sqlite.query('SELECT model_key FROM model_quota_windows ORDER BY model_key')
      .all() as Array<{ model_key: string }>;
    expect(rows).toEqual([{ model_key: 'model-2' }]);
  });

  test('a quota write during a foreign transaction commits on its own', async () => {
    const quota = factory.forOrg(ORG_ID);
    const started = deferred();
    const release = deferred();
    const foreign = transactions.runInTransaction(ORG_ID, async () => {
      await provider.openOrg(ORG_ID);
      await sql`
        INSERT INTO model_quota_windows
          (model_key, bucket, window_start, requests, tokens, reserved_requests, reserved_tokens)
        VALUES ('foreign-marker', 'rpm', 0, 1, 0, 0, 0)
      `.execute(writeExecutorFor(ORG_ID));
      started.resolve();
      await release.promise;
      throw new Error('foreign rollback');
    });
    await started.promise;

    let admitted = false;
    const admission = quota.admit('model-1', { rpm: 10 }, 5).then((result) => {
      admitted = true;
      return result;
    });
    await Bun.sleep(20);
    expect(admitted).toBe(false);
    release.resolve();

    await expect(foreign).rejects.toThrow('foreign rollback');
    expect((await admission).granted).toBe(true);
    const rows = openOrgSqlite(layout, ORG_ID)
      .sqlite.query('SELECT model_key FROM model_quota_windows ORDER BY model_key')
      .all() as Array<{ model_key: string }>;
    expect(rows).toEqual([{ model_key: 'model-1' }]);
  });

  test('a rolled-back quota write is neither kept in memory nor in the database', async () => {
    const quota = factory.forOrg(ORG_ID);
    expect((await quota.admit('model-1', { rpm: 2 }, 0)).granted).toBe(true);

    await expect(
      transactions.runInTransaction(ORG_ID, async () => {
        expect((await quota.admit('model-1', { rpm: 2 }, 0)).granted).toBe(true);
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');

    expect(reservedRequestsOf(layout)).toBe(1);
    expect((await quota.admit('model-1', { rpm: 2 }, 0)).granted).toBe(true);
    expect(reservedRequestsOf(layout)).toBe(2);
  });
});

function reservedRequestsOf(layout: HostFsLayoutPort): number {
  const row = openOrgSqlite(layout, ORG_ID)
    .sqlite.query(
      "SELECT reserved_requests FROM model_quota_windows WHERE model_key = 'model-1' AND bucket = 'rpm'",
    )
    .get() as { reserved_requests: number } | null;
  return row?.reserved_requests ?? -1;
}
