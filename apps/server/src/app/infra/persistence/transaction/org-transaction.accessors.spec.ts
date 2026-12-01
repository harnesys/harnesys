import type { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Transaction } from 'kysely';
import {
  AsyncAccessorInsideTransactionException,
  AsyncWorkInsideAccessorException,
  TransactionInsideAccessorException,
} from '../../../domain/persistence/transaction.error.ts';
import {
  kyselyExecutorFor,
  type OrgSqliteHandle,
  openOrgSqlite,
  withOrgSqlite,
  withOrgSqliteAsync,
} from '../../org-sqlite/org-sqlite-session.ts';
import {
  captureError,
  captureThrown,
  countInFile,
  countRows,
  createOrgTransactionHarness,
  deferred,
  expectErrorCode,
  insertRow,
  type OrgTransactionHarness,
} from './org-transaction.fixture.ts';

const ORG_A = 'org-a';

describe('OrgTransactionStore accessors', () => {
  let harness: OrgTransactionHarness;
  let openReaders: Database[];

  function readerOf(handle: OrgSqliteHandle): Database {
    const reader = handle.reader;
    openReaders.push(reader);
    return reader;
  }

  function countInReader(reader: Database): number {
    const row = reader.query('SELECT COUNT(*) AS count FROM tx_probe').get() as { count: number };
    return row.count;
  }

  beforeEach(async () => {
    harness = await createOrgTransactionHarness([ORG_A]);
    openReaders = [];
  });

  afterEach(() => {
    for (const reader of openReaders.splice(0)) {
      reader.close();
    }
    harness.dispose();
  });

  test('withOrgSqliteAsync outside a transaction waits for the holder and sees the commit', async () => {
    const started = deferred();
    const release = deferred();
    const holding = harness.store.runInTransaction(ORG_A, async () => {
      insertRow(harness.sessionOf(ORG_A).db, 'held');
      started.resolve();
      await release.promise;
    });
    await started.promise;
    const read = withOrgSqliteAsync(harness.layout, ORG_A, (db) => countRows(db));
    await Bun.sleep(5);

    expect(harness.sessionOf(ORG_A).sqlite.inTransaction).toBe(true);
    release.resolve();
    expect(await read).toBe(1);
    await holding;
  });

  test('withOrgSqliteAsync inside a body is rejected and writes nothing', async () => {
    const error = await captureThrown(() =>
      harness.store.runInTransaction(ORG_A, async () => {
        insertRow(harness.sessionOf(ORG_A).db, 'kept');
        await withOrgSqliteAsync(harness.layout, ORG_A, async (db) => insertRow(db, 'orphan'));
      }),
    );

    expect(error).toBeInstanceOf(AsyncAccessorInsideTransactionException);
    expectErrorCode(error, 'ASYNC_ACCESSOR_INSIDE_TRANSACTION');
    expect(countInFile(harness.probePath(ORG_A))).toBe(0);
  });

  test('an async accessor callback is rejected before it runs', async () => {
    let ran = false;
    const error = await captureThrown(() =>
      withOrgSqliteAsync(harness.layout, ORG_A, async () => {
        ran = true;
        await Bun.sleep(1);
      }),
    );

    expect(error).toBeInstanceOf(AsyncWorkInsideAccessorException);
    expectErrorCode(error, 'ASYNC_WORK_INSIDE_ACCESSOR');
    expect(ran).toBe(false);
    expect(await harness.store.runInTransaction(ORG_A, async () => 'after')).toBe('after');
  });

  test('a sync accessor inside the async accessor is rejected and writes nothing', async () => {
    let error: unknown;
    await withOrgSqliteAsync(harness.layout, ORG_A, () => {
      error = captureError(() =>
        withOrgSqlite(harness.layout, ORG_A, (db) => insertRow(db, 'orphan')),
      );
    });

    expect(error).toBeInstanceOf(TransactionInsideAccessorException);
    expectErrorCode(error, 'TRANSACTION_INSIDE_ACCESSOR');
    expect(countInFile(harness.probePath(ORG_A))).toBe(0);
  });

  test('a transaction inside an accessor callback is rejected instead of deadlocking', async () => {
    let pending: Promise<unknown> | undefined;
    await withOrgSqliteAsync(harness.layout, ORG_A, () => {
      pending = harness.store.runInTransaction(ORG_A, async () => 'nested');
    });
    const error = await captureThrown(() => pending);

    expect(error).toBeInstanceOf(TransactionInsideAccessorException);
    expectErrorCode(error, 'TRANSACTION_INSIDE_ACCESSOR');
    expect(await harness.store.runInTransaction(ORG_A, async () => 'after')).toBe('after');
  });

  test('a nested async accessor for the same org is rejected instead of deadlocking', async () => {
    let nested: Promise<unknown> | undefined;
    await withOrgSqliteAsync(harness.layout, ORG_A, () => {
      nested = withOrgSqliteAsync(harness.layout, ORG_A, () => 1);
    });
    const error = await captureThrown(() => {
      if (nested === undefined) {
        throw new Error('nested accessor was not started');
      }
      return nested;
    });

    expect(error).toBeInstanceOf(TransactionInsideAccessorException);
    expectErrorCode(error, 'TRANSACTION_INSIDE_ACCESSOR');
  });

  test('the reader sees the pre-commit rows and the committed rows', async () => {
    const handle = openOrgSqlite(harness.layout, ORG_A);
    const reader = readerOf(handle);
    let during = -1;
    await harness.store.runInTransaction(ORG_A, async () => {
      insertRow(harness.sessionOf(ORG_A).db, 'pending');
      during = countInReader(reader);
      await Bun.sleep(1);
    });

    expect(during).toBe(0);
    expect(countInReader(reader)).toBe(1);
  });

  test('a write through the reader fails', () => {
    const handle = openOrgSqlite(harness.layout, ORG_A);
    const reader = readerOf(handle);

    expect(() => reader.exec("INSERT INTO tx_probe (value) VALUES ('x')")).toThrow();
    expect(countInFile(harness.probePath(ORG_A))).toBe(0);
  });

  test('kyselyExecutorFor resolves the transaction inside its scope and the reader outside', async () => {
    const handle = openOrgSqlite(harness.layout, ORG_A);
    readerOf(handle);
    let executor: unknown;
    await harness.store.runInTransaction(ORG_A, () => {
      executor = kyselyExecutorFor(ORG_A, handle);
    });

    expect(executor).toBeInstanceOf(Transaction);
    expect(kyselyExecutorFor(ORG_A, handle)).toBe(handle.kyselyReader);
  });
});
