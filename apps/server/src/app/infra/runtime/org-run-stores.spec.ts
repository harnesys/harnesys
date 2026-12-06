import type { Database } from 'bun:sqlite';
import { afterEach, expect, test } from 'bun:test';
import type { SessionEvent } from 'harnesys';
import type { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { deferAfterCommit } from './run-append-after-park.ts';
import {
  closeHarnesses,
  harnessOf,
  ORG_ID,
  RUN_ID,
  userEvent,
} from './run-events-group-commit.fixture.ts';
import type { SqliteRunEventStore } from './sqlite-run-events.adapter.ts';

interface ObserverProbe {
  transactions?: OrgTransactionStore;
  sqlite?: Database;
  store?: SqliteRunEventStore;
  insideTransaction: boolean;
  seen: number[];
  failure?: unknown;
}

afterEach(closeHarnesses);

function completedEvent(): SessionEvent {
  return { type: 'run.completed', text: 'finished' } as SessionEvent;
}

test('a deferred observer reads committed rows without a stale transaction handle', async () => {
  const probe: ObserverProbe = { insideTransaction: false, seen: [] };
  let resolveObserved = (): void => {};
  function armObservation(): Promise<void> {
    return new Promise<void>((resolve) => {
      resolveObserved = resolve;
    });
  }
  const firstObservation = armObservation();
  const harness = harnessOf({
    observe: (_tx, runId) => {
      if (probe.transactions === undefined || probe.sqlite === undefined) {
        throw new Error('observer ran before the harness was ready');
      }
      probe.insideTransaction = probe.sqlite.inTransaction;
      deferAfterCommit(probe.transactions, ORG_ID, () => {
        void (async () => {
          try {
            await Bun.sleep(1);
            probe.seen.push((await probe.store?.listByRun(runId))?.length ?? -1);
          } catch (error) {
            probe.failure = error;
          } finally {
            resolveObserved();
          }
        })();
      });
    },
  });
  probe.transactions = harness.transactions;
  probe.sqlite = harness.sqlite;
  probe.store = harness.store;

  await harness.store.append(RUN_ID, 0, [userEvent('one'), userEvent('two')]);
  await firstObservation;

  const secondObservation = armObservation();
  await harness.store.append(RUN_ID, 0, [completedEvent()]);
  await secondObservation;

  expect(probe.insideTransaction).toBe(true);
  expect(probe.failure).toBeUndefined();
  expect(probe.seen).toEqual([2, 3]);
});
