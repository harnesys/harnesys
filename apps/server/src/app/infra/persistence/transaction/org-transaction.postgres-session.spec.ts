import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { CrossOrgTransactionException } from '../../../domain/persistence/transaction.error.ts';
import {
  captureThrown,
  countInFile,
  createPostgresShapedHarness,
  expectErrorCode,
  insertRow,
  type PostgresShapedHarness,
} from './org-transaction.fixture.ts';

const ORG_A = 'org-a';
const ORG_B = 'org-b';

describe('OrgTransactionStore with a Postgres-shaped session', () => {
  let harness: PostgresShapedHarness;

  beforeEach(async () => {
    harness = await createPostgresShapedHarness([ORG_A, ORG_B]);
  });

  afterEach(() => {
    harness.dispose();
  });

  test('the session carries no sqlite handle and no Drizzle database', () => {
    const session = harness.sessionOf(ORG_A);

    expect(session.dialect).toBe('postgres');
    expect(session.sqlite).toBeUndefined();
    expect(session.db).toBeUndefined();
  });

  test('a body that awaits commits every write', async () => {
    const result = await harness.store.runInTransaction(ORG_A, async () => {
      insertRow(harness.handleOf(ORG_A).db, 'first');
      await Bun.sleep(1);
      insertRow(harness.handleOf(ORG_A).db, 'second');
      return 'committed';
    });

    expect(result).toBe('committed');
    expect(countInFile(harness.probePath(ORG_A))).toBe(2);
  });

  test('a body that throws across awaits rolls back every write', async () => {
    const error = await captureThrown(() =>
      harness.store.runInTransaction(ORG_A, async () => {
        insertRow(harness.handleOf(ORG_A).db, 'first');
        await Bun.sleep(1);
        insertRow(harness.handleOf(ORG_A).db, 'second');
        throw new Error('boom');
      }),
    );

    expect(error).toBeInstanceOf(Error);
    expect(countInFile(harness.probePath(ORG_A))).toBe(0);
  });

  test('afterCommit runs after the owning commit', async () => {
    const seen: number[] = [];
    await harness.store.runInTransaction(ORG_A, () => {
      insertRow(harness.handleOf(ORG_A).db, 'kept');
      harness.store.afterCommit(ORG_A, () => {
        seen.push(countInFile(harness.probePath(ORG_A)));
      });
    });

    expect(seen).toEqual([1]);
  });

  test('afterCommit does not run when the body fails', async () => {
    let ran = false;
    const error = await captureThrown(() =>
      harness.store.runInTransaction(ORG_A, () => {
        harness.store.afterCommit(ORG_A, () => {
          ran = true;
        });
        throw new Error('boom');
      }),
    );

    expect(error).toBeInstanceOf(Error);
    expect(ran).toBe(false);
  });

  test('a nested same-org call reuses the transaction and afterCommit rides the outer scope', async () => {
    const handle = harness.handleOf(ORG_A);
    const order: string[] = [];
    const spy = spyOn(handle.sqlite, 'prepare');
    try {
      await harness.store.runInTransaction(ORG_A, async () => {
        insertRow(handle.db, 'outer');
        await harness.store.runInTransaction(ORG_A, async () => {
          insertRow(handle.db, 'inner');
          harness.store.afterCommit(ORG_A, () => {
            order.push('nested after commit');
          });
        });
        order.push('outer body');
      });
      expect(spy.mock.calls.filter((call) => call[0] === 'BEGIN IMMEDIATE')).toHaveLength(1);
      expect(spy.mock.calls.filter((call) => call[0] === 'COMMIT')).toHaveLength(1);
    } finally {
      spy.mockRestore();
    }

    expect(order).toEqual(['outer body', 'nested after commit']);
    expect(countInFile(harness.probePath(ORG_A))).toBe(2);
  });

  test('a transaction cannot touch another org', async () => {
    const error = await captureThrown(() =>
      harness.store.runInTransaction(ORG_A, async () => {
        insertRow(harness.handleOf(ORG_A).db, 'a');
        await Bun.sleep(1);
        await harness.store.runInTransaction(ORG_B, async () => 'b');
      }),
    );

    expect(error).toBeInstanceOf(CrossOrgTransactionException);
    expectErrorCode(error, 'CROSS_ORG_TRANSACTION');
    expect(countInFile(harness.probePath(ORG_A))).toBe(0);
    expect(countInFile(harness.probePath(ORG_B))).toBe(0);
  });
});
