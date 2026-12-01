import { afterEach, expect, test } from 'bun:test';
import type { TransactionScope } from '../../domain/persistence/transaction-context.ts';
import {
  currentTransactionScope,
  runInTransactionScope,
} from '../../domain/persistence/transaction-context.ts';
import {
  captureThrown,
  closeHarnesses,
  deferred,
  eventCount,
  eventRows,
  harnessOf,
  ORG_ID,
  OTHER_ORG_ID,
  RUN_ID,
  userEvent,
} from './run-events-group-commit.fixture.ts';

afterEach(closeHarnesses);

test('an async append inside a transaction is rejected before writing', async () => {
  const { store, transactions, sqlite } = harnessOf();
  let error: unknown;
  await transactions.runInTransaction(ORG_ID, async () => {
    error = await captureThrown(() => store.append(RUN_ID, 0, [userEvent('rejected')]));
  });

  expect((error as { errorCode?: string }).errorCode).toBe('TRANSACTION_SCOPED_WRITE_REQUIRED');
  expect(eventCount(sqlite)).toBe(0);
});

test('an append from a stale scope is rejected before writing', async () => {
  const { store, transactions, sqlite } = harnessOf();
  let stale: TransactionScope | undefined;
  await transactions.runInTransaction(ORG_ID, () => {
    stale = currentTransactionScope();
  });
  if (stale === undefined) {
    throw new Error('scope was not captured');
  }
  const error = await runInTransactionScope(stale, () =>
    captureThrown(() => store.append(RUN_ID, 0, [userEvent('stale')])),
  );

  expect((error as { errorCode?: string }).errorCode).toBe('TRANSACTION_HANDLE_EXPIRED');
  expect(eventCount(sqlite)).toBe(0);
});

test('a flush triggered while a transaction holds the org runs after commit', async () => {
  const { store, transactions, sqlite } = harnessOf();
  const started = deferred();
  const release = deferred();
  const holding = transactions.runInTransaction(ORG_ID, async () => {
    started.resolve();
    await release.promise;
  });
  await started.promise;
  const appended = store.append(RUN_ID, 0, [userEvent('queued')]);
  await Bun.sleep(20);
  expect(sqlite.inTransaction).toBe(true);
  expect(eventCount(sqlite)).toBe(0);
  release.resolve();
  await holding;
  const stored = await appended;
  expect(stored[0]?.seq).toBe(1);
  expect(eventRows(sqlite)).toEqual([{ seq: 1, type: 'user', text: 'queued' }]);
});

test('an append from a transaction of another org is rejected', async () => {
  const { store, transactions, sqlite } = harnessOf();
  const error = await captureThrown(() =>
    transactions.runInTransaction(OTHER_ORG_ID, async () => {
      await store.append(RUN_ID, 0, [userEvent('cross')]);
    }),
  );

  expect((error as { errorCode?: string }).errorCode).toBe('CROSS_ORG_TRANSACTION');
  expect(eventCount(sqlite)).toBe(0);
});
