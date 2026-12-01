import { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import {
  AsyncTransactionUnsupportedException,
  ConcurrentOrgTransactionException,
  CrossOrgTransactionException,
  TransactionHandleExpiredException,
} from '../../../domain/persistence/transaction.error.ts';
import type { TransactionScope } from '../../../domain/persistence/transaction-context.ts';
import {
  currentTransactionScope,
  runInTransactionScope,
} from '../../../domain/persistence/transaction-context.ts';
import { exit } from '../../../domain/persistence/transactional.decorator.ts';
import { sqliteClient } from '../../knowledge/sqlite-client.ts';
import type { OrgSqliteDb } from '../../org-sqlite/org-sqlite-session.ts';
import {
  invalidateOrgSqliteCache,
  openOrgSqlite,
  withOrgSqlite,
  withOrgSqliteAsync,
} from '../../org-sqlite/org-sqlite-session.ts';
import type { OrgSession } from '../persistence-provider.ts';
import { SqlitePersistenceProvider } from '../sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from './org-transaction.store.ts';

const ORG_A = 'org-a';
const ORG_B = 'org-b';

function layoutAt(home: string): HostFsLayoutPort {
  return {
    orgDbPath: (orgId: string) => join(home, 'orgs', orgId, 'org.db'),
    ensureOrgDir: (orgId: string) => {
      mkdirSync(join(home, 'orgs', orgId), { recursive: true });
    },
  } as HostFsLayoutPort;
}

function countRows(db: OrgSqliteDb): number {
  const row = sqliteClient(db).query('SELECT COUNT(*) AS count FROM tx_probe').get() as {
    count: number;
  };
  return row.count;
}

function countInFile(path: string): number {
  const sqlite = new Database(path);
  try {
    const row = sqlite.query('SELECT COUNT(*) AS count FROM tx_probe').get() as { count: number };
    return row.count;
  } finally {
    sqlite.close();
  }
}

function insertInto(db: OrgSqliteDb, value: string): void {
  sqliteClient(db).query('INSERT INTO tx_probe (value) VALUES (?)').run(value);
}

function captureError(work: () => unknown): unknown {
  try {
    work();
  } catch (error) {
    return error;
  }
  return undefined;
}

async function captureThrown(work: () => unknown): Promise<unknown> {
  try {
    await work();
  } catch (error) {
    return error;
  }
  return undefined;
}

function expectErrorCode(error: unknown, code: string): void {
  expect((error as { readonly errorCode?: string }).errorCode).toBe(code);
}

describe('OrgTransactionStore', () => {
  let home: string;
  let layout: HostFsLayoutPort;
  let provider: SqlitePersistenceProvider;
  let store: OrgTransactionStore;
  let sessions: Map<string, OrgSession>;

  function sessionOf(orgId: string): OrgSession {
    const session = sessions.get(orgId);
    if (session === undefined) {
      throw new Error(`session for ${orgId} is not open`);
    }
    return session;
  }

  function insertRow(orgId: string, value: string): void {
    withOrgSqlite(layout, orgId, (db) => insertInto(db, value));
  }

  beforeEach(async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-org-transaction-'));
    layout = layoutAt(home);
    provider = new SqlitePersistenceProvider(layout);
    store = new OrgTransactionStore(provider);
    sessions = new Map<string, OrgSession>();
    for (const orgId of [ORG_A, ORG_B]) {
      const session = await provider.openOrg(orgId);
      session.sqlite.exec('CREATE TABLE tx_probe (value TEXT NOT NULL)');
      sessions.set(orgId, session);
    }
  });

  afterEach(() => {
    for (const session of sessions.values()) {
      invalidateOrgSqliteCache(layout, session.orgId);
      session.sqlite.close();
    }
    sessions.clear();
    rmSync(home, { recursive: true, force: true });
  });

  test('commit persists every write', async () => {
    const result = await store.runInTransaction(ORG_A, () => {
      insertRow(ORG_A, 'first');
      insertRow(ORG_A, 'second');
      return 'committed';
    });

    expect(result).toBe('committed');
    expect(countInFile(layout.orgDbPath(ORG_A))).toBe(2);
  });

  test('a thrown body rolls back every write', async () => {
    const error = await captureThrown(() =>
      store.runInTransaction(ORG_A, () => {
        insertRow(ORG_A, 'first');
        insertRow(ORG_A, 'second');
        throw new Error('boom');
      }),
    );

    expect(error).toBeInstanceOf(Error);
    expect(countInFile(layout.orgDbPath(ORG_A))).toBe(0);
    expect(countRows(sessionOf(ORG_A).db)).toBe(0);
  });

  test('a nested same-org call reuses the open transaction', async () => {
    const spy = spyOn(sessionOf(ORG_A).sqlite, 'exec');
    const values: Array<number | Promise<number>> = [];
    try {
      await store.runInTransaction(ORG_A, () => {
        insertRow(ORG_A, 'outer');
        values.push(
          store.runInTransaction(ORG_A, () => {
            insertRow(ORG_A, 'inner');
            return 1;
          }),
        );
        return 0;
      });
      expect(values).toEqual([1]);
      expect(spy.mock.calls.filter((call) => call[0] === 'BEGIN IMMEDIATE')).toHaveLength(1);
      expect(spy.mock.calls.filter((call) => call[0] === 'COMMIT')).toHaveLength(1);
    } finally {
      spy.mockRestore();
    }

    expect(countInFile(layout.orgDbPath(ORG_A))).toBe(2);
  });

  test('a throwing nested body rolls back the outer transaction', async () => {
    const error = await captureThrown(() =>
      store.runInTransaction(ORG_A, () => {
        insertRow(ORG_A, 'outer');
        store.runInTransaction(ORG_A, () => {
          insertRow(ORG_A, 'inner');
          throw new Error('inner boom');
        });
        return 'committed';
      }),
    );

    expect(error).toBeInstanceOf(Error);
    if (error instanceof Error) {
      expect(error.message).toBe('inner boom');
    }
    expect(countInFile(layout.orgDbPath(ORG_A))).toBe(0);
    expect(countRows(sessionOf(ORG_A).db)).toBe(0);
  });

  test('withOrgSqliteAsync inside a body is rejected and writes nothing', async () => {
    const pending: Array<Promise<unknown>> = [];
    const error = await captureThrown(() =>
      store.runInTransaction(ORG_A, () => {
        insertRow(ORG_A, 'kept');
        pending.push(
          captureThrown(() =>
            withOrgSqliteAsync(layout, ORG_A, async (db) => insertInto(db, 'orphan')),
          ),
        );
        throw new Error('boom');
      }),
    );
    const [asyncError] = await Promise.all(pending);

    expect(error).toBeInstanceOf(Error);
    expect(asyncError).toBeInstanceOf(AsyncTransactionUnsupportedException);
    expectErrorCode(asyncError, 'ASYNC_TRANSACTION_UNSUPPORTED');
    expect(countInFile(layout.orgDbPath(ORG_A))).toBe(0);
  });

  test('a thenable body is rejected and rolled back', async () => {
    const error = await captureThrown(() =>
      store.runInTransaction(ORG_A, async () => {
        insertRow(ORG_A, 'async');
        return 'value';
      }),
    );

    expect(error).toBeInstanceOf(AsyncTransactionUnsupportedException);
    expect(countInFile(layout.orgDbPath(ORG_A))).toBe(0);
  });

  test('a captured scope is rejected after commit', async () => {
    const box: { scope?: TransactionScope } = {};
    await store.runInTransaction(ORG_A, () => {
      box.scope = currentTransactionScope();
      return 0;
    });
    const scope = box.scope;
    if (scope === undefined) {
      throw new Error('scope was not captured');
    }
    const error = runInTransactionScope(scope, () =>
      captureError(() => withOrgSqlite(layout, ORG_A, (db) => countRows(db))),
    );

    expect(error).toBeInstanceOf(TransactionHandleExpiredException);
    expectErrorCode(error, 'TRANSACTION_HANDLE_EXPIRED');
  });

  test('a scope whose transaction already ended is rejected', async () => {
    const error = await captureThrown(() =>
      store.runInTransaction(ORG_A, () => {
        sessionOf(ORG_A).sqlite.exec('COMMIT');
        return withOrgSqlite(layout, ORG_A, (db) => countRows(db));
      }),
    );

    expect(error).toBeInstanceOf(TransactionHandleExpiredException);
  });

  test('a body that commits itself fails with TRANSACTION_HANDLE_EXPIRED and frees the org', async () => {
    const error = await captureThrown(() =>
      store.runInTransaction(ORG_A, () => {
        insertRow(ORG_A, 'manual');
        sessionOf(ORG_A).sqlite.exec('COMMIT');
        return 'committed';
      }),
    );

    expect(error).toBeInstanceOf(TransactionHandleExpiredException);
    expectErrorCode(error, 'TRANSACTION_HANDLE_EXPIRED');
    const result = await store.runInTransaction(ORG_A, () => {
      insertRow(ORG_A, 'after');
      return 'ok';
    });
    expect(result).toBe('ok');
    expect(countInFile(layout.orgDbPath(ORG_A))).toBe(2);
  });

  test('exit lets a callback scheduled inside the body read after commit', async () => {
    const scheduled: Array<Promise<number>> = [];
    await store.runInTransaction(ORG_A, () => {
      insertRow(ORG_A, 'exiting');
      scheduled.push(
        Promise.resolve().then(() =>
          exit(() => withOrgSqlite(layout, ORG_A, (db) => countRows(db))),
        ),
      );
      return 0;
    });
    const [deferred] = scheduled;
    if (deferred === undefined) {
      throw new Error('callback was not scheduled');
    }

    expect(await deferred).toBe(1);
  });

  test('a transaction cannot touch another org through withOrgSqlite', async () => {
    const error = await captureThrown(() =>
      store.runInTransaction(ORG_A, () => {
        insertRow(ORG_A, 'a');
        return withOrgSqlite(layout, ORG_B, (db) => countRows(db));
      }),
    );

    expect(error).toBeInstanceOf(CrossOrgTransactionException);
    expectErrorCode(error, 'CROSS_ORG_TRANSACTION');
    expect(countInFile(layout.orgDbPath(ORG_A))).toBe(0);
    expect(countInFile(layout.orgDbPath(ORG_B))).toBe(0);
  });

  test('openOrgSqlite for another org inside a transaction is rejected', async () => {
    const error = await captureThrown(() =>
      store.runInTransaction(ORG_A, () => {
        insertRow(ORG_A, 'a');
        return openOrgSqlite(layout, ORG_B);
      }),
    );

    expect(error).toBeInstanceOf(CrossOrgTransactionException);
    expect(countInFile(layout.orgDbPath(ORG_A))).toBe(0);
  });

  test('a scope-less caller cannot read while the org is held', async () => {
    const error = await captureThrown(() =>
      store.runInTransaction(ORG_A, () =>
        exit(() => withOrgSqlite(layout, ORG_A, (db) => countRows(db))),
      ),
    );

    expect(error).toBeInstanceOf(ConcurrentOrgTransactionException);
    expectErrorCode(error, 'ORG_TRANSACTION_IN_PROGRESS');
  });

  test('a second concurrent transaction for one org is rejected without waiting', async () => {
    const first = store.runInTransaction(ORG_A, () => {
      insertRow(ORG_A, 'first');
      return 'first';
    });
    const error = await captureThrown(() => store.runInTransaction(ORG_A, () => 'second'));

    expect(error).toBeInstanceOf(ConcurrentOrgTransactionException);
    expectErrorCode(error, 'ORG_TRANSACTION_IN_PROGRESS');
    expect(await first).toBe('first');
    expect(countInFile(layout.orgDbPath(ORG_A))).toBe(1);
  });
});
