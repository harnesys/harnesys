import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { sql } from 'kysely';
import { CrossOrgTransactionException } from '../../../domain/persistence/transaction.error.ts';
import { currentTransactionScope } from '../../../domain/persistence/transaction-context.ts';
import { activeOrgTransaction, transactionExecutorOf } from './active-org-transaction.ts';
import {
  captureThrown,
  countInFile,
  createConcurrentPostgresHarness,
  createPostgresShapedHarness,
  deferred,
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

async function insertInScope(orgId: string, value: string): Promise<void> {
  const executor = transactionExecutorOf(orgId);
  if (executor === undefined) {
    throw new Error('no active transaction executor');
  }
  await sql`INSERT INTO tx_probe (value) VALUES (${value})`.execute(executor);
}

async function countInScope(orgId: string): Promise<number> {
  const executor = transactionExecutorOf(orgId);
  if (executor === undefined) {
    throw new Error('no active transaction executor');
  }
  const result = await sql<{ count: number }>`SELECT COUNT(*) AS count FROM tx_probe`.execute(
    executor,
  );
  return result.rows[0]?.count ?? 0;
}

describe('OrgTransactionStore concurrent Postgres-shaped transactions', () => {
  test('two concurrent transactions for one org commit independently', async () => {
    const harness = await createConcurrentPostgresHarness(ORG_A);
    try {
      const firstEntered = deferred();
      const secondEntered = deferred();
      const firstCommitted = deferred();
      const order: string[] = [];
      const scopeIds: string[] = [];

      const first = harness.store.runInTransaction(ORG_A, async () => {
        const scope = currentTransactionScope();
        if (scope === undefined) {
          throw new Error('first transaction has no scope');
        }
        scopeIds.push(scope.scopeId);
        await insertInScope(ORG_A, 'first');
        const inside = await countInScope(ORG_A);
        order.push(`first-body:${inside}`);
        firstEntered.resolve();
        await secondEntered.promise;
        harness.store.afterCommit(ORG_A, () => {
          order.push('first-after');
          firstCommitted.resolve();
        });
      });
      const second = harness.store.runInTransaction(ORG_A, async () => {
        const scope = currentTransactionScope();
        if (scope === undefined) {
          throw new Error('second transaction has no scope');
        }
        scopeIds.push(scope.scopeId);
        order.push('second-body');
        secondEntered.resolve();
        await firstEntered.promise;
        await firstCommitted.promise;
        await insertInScope(ORG_A, 'second');
        const inside = await countInScope(ORG_A);
        order.push(`second-visible:${inside}`);
        harness.store.afterCommit(ORG_A, () => {
          order.push('second-after');
        });
      });

      await Promise.all([firstEntered.promise, secondEntered.promise]);
      expect(activeOrgTransaction(ORG_A)).toBeUndefined();
      await Promise.all([first, second]);

      expect(scopeIds).toHaveLength(2);
      expect(new Set(scopeIds).size).toBe(2);
      expect(order).toContain('first-body:1');
      expect(order).toContain('second-visible:2');
      expect(order.indexOf('first-after')).toBeLessThan(order.indexOf('second-visible:2'));
      expect(order.indexOf('first-after')).toBeLessThan(order.indexOf('second-after'));
      expect(order).toContain('second-after');
      expect(countInFile(harness.probePath(ORG_A))).toBe(2);
    } finally {
      harness.dispose();
    }
  });
});
