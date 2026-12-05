import type { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Transaction } from 'kysely';
import { BareOrgWriteException } from '../../../domain/persistence/transaction.error.ts';
import { writeExecutorFor } from '../../org-sqlite/org-executor.ts';
import {
  kyselyExecutorFor,
  type OrgSqliteHandle,
  openOrgSqlite,
} from '../../org-sqlite/org-sqlite-session.ts';
import {
  countInFile,
  createOrgTransactionHarness,
  insertRow,
  type OrgTransactionHarness,
} from './org-transaction.fixture.ts';

const ORG_A = 'org-a';

describe('OrgTransactionStore executors', () => {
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

  test('writeExecutorFor resolves the transaction inside its scope and refuses bare writes outside', async () => {
    let executor: unknown;
    await harness.store.runInTransaction(ORG_A, () => {
      executor = writeExecutorFor(ORG_A);
    });

    expect(executor).toBeInstanceOf(Transaction);
    expect(() => writeExecutorFor(ORG_A)).toThrow(BareOrgWriteException);
  });
});
