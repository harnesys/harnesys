import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import {
  ConcurrentOrgTransactionException,
  CrossOrgTransactionException,
  DatabaseBusyException,
  TransactionHandleExpiredException,
} from '../../../domain/persistence/transaction.error.ts';
import {
  currentTransactionScope,
  exitTransactionScope,
  runInTransactionScope,
} from '../../../domain/persistence/transaction-context.ts';
import { withOrgSqlite } from '../../org-sqlite/org-sqlite-session.ts';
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
const ORG_B = 'org-b';

describe('OrgTransactionStore', () => {
  let harness: OrgTransactionHarness;

  beforeEach(async () => {
    harness = await createOrgTransactionHarness([ORG_A, ORG_B]);
  });

  afterEach(() => {
    harness.dispose();
  });

  test('a body that awaits commits every write', async () => {
    const result = await harness.store.runInTransaction(ORG_A, async () => {
      insertRow(harness.sessionOf(ORG_A).db, 'first');
      await Bun.sleep(1);
      insertRow(harness.sessionOf(ORG_A).db, 'second');
      return 'committed';
    });

    expect(result).toBe('committed');
    expect(countInFile(harness.probePath(ORG_A))).toBe(2);
  });

  test('a busy transaction error maps to the domain conflict contract', async () => {
    const error = await captureThrown(() =>
      harness.store.runInTransaction(ORG_A, () => {
        throw Object.assign(new Error('database is locked'), { code: 'SQLITE_BUSY' });
      }),
    );

    expect(error).toBeInstanceOf(DatabaseBusyException);
    expectErrorCode(error, 'DATABASE_BUSY');
  });

  test('a body that throws across awaits rolls back every write', async () => {
    const error = await captureThrown(() =>
      harness.store.runInTransaction(ORG_A, async () => {
        insertRow(harness.sessionOf(ORG_A).db, 'first');
        await Bun.sleep(1);
        insertRow(harness.sessionOf(ORG_A).db, 'second');
        throw new Error('boom');
      }),
    );

    expect(error).toBeInstanceOf(Error);
    expect(countInFile(harness.probePath(ORG_A))).toBe(0);
    expect(countRows(harness.sessionOf(ORG_A).db)).toBe(0);
  });

  test('a nested same-org call reuses the transaction and issues one BEGIN IMMEDIATE', async () => {
    const session = harness.sessionOf(ORG_A);
    const spy = spyOn(session.sqlite, 'prepare');
    try {
      const value = await harness.store.runInTransaction(ORG_A, async () => {
        insertRow(session.db, 'outer');
        return harness.store.runInTransaction(ORG_A, async () => {
          await Bun.sleep(1);
          insertRow(session.db, 'inner');
          return 1;
        });
      });
      expect(value).toBe(1);
      expect(spy.mock.calls.filter((call) => call[0] === 'BEGIN IMMEDIATE')).toHaveLength(1);
      expect(spy.mock.calls.filter((call) => call[0] === 'COMMIT')).toHaveLength(1);
    } finally {
      spy.mockRestore();
    }
    expect(countInFile(harness.probePath(ORG_A))).toBe(2);
  });

  test('a throwing nested body rolls back the outer transaction', async () => {
    const error = await captureThrown(() =>
      harness.store.runInTransaction(ORG_A, async () => {
        insertRow(harness.sessionOf(ORG_A).db, 'outer');
        await Bun.sleep(1);
        await harness.store.runInTransaction(ORG_A, async () => {
          insertRow(harness.sessionOf(ORG_A).db, 'inner');
          throw new Error('inner boom');
        });
        return 'committed';
      }),
    );

    expect(error).toBeInstanceOf(Error);
    if (error instanceof Error) {
      expect(error.message).toBe('inner boom');
    }
    expect(countInFile(harness.probePath(ORG_A))).toBe(0);
  });

  test('two top-level transactions serialize and the second sees the first commit', async () => {
    const order: string[] = [];
    const first = harness.store.runInTransaction(ORG_A, async () => {
      insertRow(harness.sessionOf(ORG_A).db, 'first');
      await Bun.sleep(5);
      order.push('first');
    });
    const second = harness.store.runInTransaction(ORG_A, async () => {
      order.push(`second:${countRows(harness.sessionOf(ORG_A).db)}`);
    });

    await Promise.all([first, second]);
    expect(order).toEqual(['first', 'second:1']);
  });

  test('a scope-less caller is rejected while the org is held and the queue recovers', async () => {
    const started = deferred();
    const release = deferred();
    const holding = harness.store.runInTransaction(ORG_A, async () => {
      started.resolve();
      await release.promise;
    });
    await started.promise;
    const error = captureError(() => withOrgSqlite(harness.layout, ORG_A, (db) => countRows(db)));

    expect(error).toBeInstanceOf(ConcurrentOrgTransactionException);
    expectErrorCode(error, 'ORG_TRANSACTION_IN_PROGRESS');
    release.resolve();
    await holding;
    const next = await harness.store.runInTransaction(ORG_A, async () => 'ok');
    expect(next).toBe('ok');
  });

  test('a captured scope is rejected after commit', async () => {
    let captured = currentTransactionScope();
    await harness.store.runInTransaction(ORG_A, () => {
      captured = currentTransactionScope();
    });
    if (captured === undefined) {
      throw new Error('scope was not captured');
    }
    const error = runInTransactionScope(captured, () =>
      captureError(() => withOrgSqlite(harness.layout, ORG_A, (db) => countRows(db))),
    );
    const reentry = await runInTransactionScope(captured, () =>
      captureThrown(() => harness.store.runInTransaction(ORG_A, () => 'stale')),
    );

    expect(error).toBeInstanceOf(TransactionHandleExpiredException);
    expectErrorCode(error, 'TRANSACTION_HANDLE_EXPIRED');
    expect(reentry).toBeInstanceOf(TransactionHandleExpiredException);
  });

  test('a body that commits itself fails with TRANSACTION_HANDLE_EXPIRED and frees the org', async () => {
    const session = harness.sessionOf(ORG_A);
    const error = await captureThrown(() =>
      harness.store.runInTransaction(ORG_A, async () => {
        insertRow(session.db, 'manual');
        session.sqlite.exec('COMMIT');
        await Bun.sleep(1);
        return 'committed';
      }),
    );

    expect(error).toBeInstanceOf(TransactionHandleExpiredException);
    expectErrorCode(error, 'TRANSACTION_HANDLE_EXPIRED');
    const result = await harness.store.runInTransaction(ORG_A, async () => {
      insertRow(session.db, 'after');
      return 'ok';
    });
    expect(result).toBe('ok');
    expect(countInFile(harness.probePath(ORG_A))).toBe(2);
  });

  test('a transaction cannot touch another org through withOrgSqlite', async () => {
    const error = await captureThrown(() =>
      harness.store.runInTransaction(ORG_A, async () => {
        insertRow(harness.sessionOf(ORG_A).db, 'a');
        await Bun.sleep(1);
        return withOrgSqlite(harness.layout, ORG_B, (db) => countRows(db));
      }),
    );

    expect(error).toBeInstanceOf(CrossOrgTransactionException);
    expectErrorCode(error, 'CROSS_ORG_TRANSACTION');
    expect(countInFile(harness.probePath(ORG_A))).toBe(0);
    expect(countInFile(harness.probePath(ORG_B))).toBe(0);
  });

  test('a rejected body releases the mutex for the next transaction', async () => {
    await captureThrown(() =>
      harness.store.runInTransaction(ORG_A, async () => {
        insertRow(harness.sessionOf(ORG_A).db, 'lost');
        throw new Error('boom');
      }),
    );
    const result = await harness.store.runInTransaction(ORG_A, async () => {
      insertRow(harness.sessionOf(ORG_A).db, 'kept');
      return countRows(harness.sessionOf(ORG_A).db);
    });

    expect(result).toBe(1);
    expect(countInFile(harness.probePath(ORG_A))).toBe(1);
  });

  test('exit runs a callback outside the transaction scope', async () => {
    let inside: string | undefined;
    let outside: string | undefined;
    await harness.store.runInTransaction(ORG_A, () => {
      inside = currentTransactionScope()?.orgId;
      outside = exitTransactionScope(() => currentTransactionScope()?.orgId);
    });

    expect(inside).toBe(ORG_A);
    expect(outside).toBeUndefined();
  });

  test('afterCommit runs after the data is durable', async () => {
    const seen: number[] = [];
    await harness.store.runInTransaction(ORG_A, () => {
      insertRow(harness.sessionOf(ORG_A).db, 'kept');
      harness.store.afterCommit(ORG_A, () => {
        seen.push(countInFile(harness.probePath(ORG_A)));
      });
    });

    expect(seen).toEqual([1]);
  });

  test('afterCommit can open an org transaction after the mutex and scope are released', async () => {
    let callbackScope: string | undefined;
    let callbackTx: Promise<string> | undefined;
    await harness.store.runInTransaction(ORG_A, () => {
      insertRow(harness.sessionOf(ORG_A).db, 'kept');
      harness.store.afterCommit(ORG_A, () => {
        callbackScope = currentTransactionScope()?.orgId;
        callbackTx = harness.store.runInTransaction(ORG_A, async () => {
          insertRow(harness.sessionOf(ORG_A).db, 'from-callback');
          return 'callback';
        });
      });
    });

    expect(callbackScope).toBeUndefined();
    if (callbackTx === undefined) {
      throw new Error('after-commit callback did not open a transaction');
    }
    expect(await callbackTx).toBe('callback');
    expect(countInFile(harness.probePath(ORG_A))).toBe(2);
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

  test('afterCommit registered by a nested transaction runs after the outer commit', async () => {
    const order: string[] = [];
    await harness.store.runInTransaction(ORG_A, async () => {
      insertRow(harness.sessionOf(ORG_A).db, 'kept');
      await harness.store.runInTransaction(ORG_A, () => {
        harness.store.afterCommit(ORG_A, () => {
          order.push(`committed:${countInFile(harness.probePath(ORG_A))}`);
        });
      });
      order.push('outer body');
    });

    expect(order).toEqual(['outer body', 'committed:1']);
  });

  test('a synchronous afterCommit throw is logged and does not change the commit', async () => {
    const ran: string[] = [];
    await harness.store.runInTransaction(ORG_A, () => {
      insertRow(harness.sessionOf(ORG_A).db, 'kept');
      harness.store.afterCommit(ORG_A, () => {
        throw new Error('sync boom');
      });
      harness.store.afterCommit(ORG_A, () => {
        ran.push('next');
      });
    });

    expect(ran).toEqual(['next']);
    expect(countInFile(harness.probePath(ORG_A))).toBe(1);
    expect(harness.logger.errors).toHaveLength(1);
    expect(harness.logger.errors[0]?.msg).toBe('after-commit callback failed');
  });

  test('an async afterCommit rejection is logged and does not change the commit', async () => {
    await harness.store.runInTransaction(ORG_A, () => {
      insertRow(harness.sessionOf(ORG_A).db, 'kept');
      harness.store.afterCommit(ORG_A, async () => {
        await Bun.sleep(1);
        throw new Error('async boom');
      });
    });
    await Bun.sleep(2);

    expect(countInFile(harness.probePath(ORG_A))).toBe(1);
    expect(harness.logger.errors).toHaveLength(1);
    expect(harness.logger.errors[0]?.obj).toMatchObject({ error: 'async boom' });
  });

  test('afterCommit for another org inside a transaction is rejected', async () => {
    const error = await captureThrown(() =>
      harness.store.runInTransaction(ORG_A, () => {
        harness.store.afterCommit(ORG_B, () => {});
      }),
    );

    expect(error).toBeInstanceOf(CrossOrgTransactionException);
    expectErrorCode(error, 'CROSS_ORG_TRANSACTION');
  });
});
