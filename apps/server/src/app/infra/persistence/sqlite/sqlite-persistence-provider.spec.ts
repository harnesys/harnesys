import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { sql, Transaction } from 'kysely';
import { ConcurrentOrgTransactionException } from '../../../domain/persistence/transaction.error.ts';
import { writeExecutorFor } from '../../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../../org-sqlite/org-sqlite-session.ts';
import {
  captureError,
  countInFile,
  createOrgTransactionHarness,
  deferred,
  expectErrorCode,
  insertRow,
  type OrgTransactionHarness,
} from '../transaction/org-transaction.fixture.ts';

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

  test('a root write outside the scope is rejected before it touches the connection', async () => {
    const entered = deferred();
    const release = deferred();
    const holding = harness.store.runInTransaction(ORG_ID, async () => {
      entered.resolve();
      await release.promise;
    });
    await entered.promise;

    const session = await harness.provider.openOrg(ORG_ID);
    const error = captureError(() => writeExecutorFor(ORG_ID, session));

    expect(error).toBeInstanceOf(ConcurrentOrgTransactionException);
    expectErrorCode(error, 'ORG_TRANSACTION_IN_PROGRESS');
    release.resolve();
    await holding;
    expect(writeExecutorFor(ORG_ID, session)).toBe(session.kysely);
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

    const session = await harness.provider.openOrg(ORG_ID);
    const error = captureError(() => writeExecutorFor(ORG_ID, session));

    expect(error).toBeInstanceOf(ConcurrentOrgTransactionException);
    expect((error as Error).message).toContain('append run events for run run-1');
    release.resolve();
    await holding;
  });

  test('a write inside the owning scope goes to the transaction', async () => {
    let inside: unknown;
    await harness.store.runInTransaction(ORG_ID, async () => {
      const session = await harness.provider.openOrg(ORG_ID);
      inside = writeExecutorFor(ORG_ID, session);
    });

    const outside = await harness.provider.openOrg(ORG_ID);
    expect(inside).toBeInstanceOf(Transaction);
    expect(writeExecutorFor(ORG_ID, outside)).toBe(outside.kysely);
  });
});
