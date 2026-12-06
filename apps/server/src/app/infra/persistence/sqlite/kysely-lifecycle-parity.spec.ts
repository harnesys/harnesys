import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { and, asc, desc, eq, inArray, isNull, type SQL } from 'drizzle-orm';
import { RUN_NON_TERMINAL, type RunRecord } from 'harnesys';
import type { RunRow } from '../../org-sqlite/schema/index.ts';
import * as schema from '../../org-sqlite/schema/index.ts';
import { PendingCheckpointStore } from '../../runtime/pending-checkpoint.store.ts';
import { runStoreSessionOf } from '../../runtime/run-append-context.ts';
import { SqliteRunEventStore } from '../../runtime/sqlite-run-events.adapter.ts';
import {
  DEFAULT_LIST_LIMIT,
  DEFAULT_STALE_RUN_GRACE_MS,
} from '../../runtime/sqlite-run-lifecycle.adapter.ts';
import { rowToRecord } from '../../runtime/sqlite-run-records.ts';
import type { Fixture } from './kysely-parity.fixture.ts';
import {
  claimableWhere,
  dueWhere,
  insertRunWithDrizzle,
  insertThreadWithDrizzle,
  NOW,
  ORG_ID,
  OTHER_ORG_ID,
  openFixture,
  oracleClaim,
  oracleRenewLease,
  runLifecycleOf,
  staleWhere,
  TIMESTAMP,
  waitingWhere,
} from './kysely-parity.fixture.ts';
import { seedLifecycleRows } from './kysely-parity-seed.ts';
import { sessionOfOrg, transactionStoreOf } from './persistence-session.fixture.ts';

let fixture: Fixture;

beforeEach(() => {
  fixture = openFixture();
});

afterEach(() => {
  fixture.sqlite.close();
});

const runs = schema.runsTable;
const STALE_NOW = Date.parse(NOW) + 3_600_000;

function recordOf(row: RunRow | undefined): RunRecord | null {
  return row ? rowToRecord(row) : null;
}

function rowsOf(rows: RunRow[]): RunRecord[] {
  return rows.map((row) => rowToRecord(row));
}

function selectOf(where: SQL | undefined, order: SQL, limit?: number): RunRecord[] {
  const query = fixture.db.select().from(runs).where(where).orderBy(order);
  return rowsOf(limit === undefined ? query.all() : query.limit(limit).all());
}

function getOf(runId: string): RunRecord | null {
  return recordOf(
    fixture.db
      .select()
      .from(runs)
      .where(and(eq(runs.orgId, ORG_ID), eq(runs.runId, runId)))
      .get(),
  );
}

function activeOf(threadId: string): RunRecord | null {
  const query = and(
    eq(runs.orgId, ORG_ID),
    eq(runs.threadId, threadId),
    isNull(runs.parentRunId),
    inArray(runs.status, [...RUN_NON_TERMINAL]),
  );
  return selectOf(query, desc(runs.createdAt), 1)[0] ?? null;
}

describe('run lifecycle parity', () => {
  test('reads and lists match their drizzle queries', async () => {
    seedLifecycleRows(fixture);
    const store = runLifecycleOf(fixture);
    const claimOrder = asc(runs.createdAt);
    const dueOrder = asc(runs.waitFireAt);
    const updatedOrder = asc(runs.updatedAt);
    const L = DEFAULT_LIST_LIMIT;
    const before = '2026-11-05T00:00:02.000Z';
    const dueNow = TIMESTAMP + 10_000;
    const children = selectOf(eq(runs.parentRunId, 'r-read'), claimOrder);

    expect(await store.get('r-read')).toEqual(getOf('r-read'));
    expect(await store.activeByThread('t-read')).toEqual(activeOf('t-read'));
    expect(await store.get('r-none')).toBeNull();
    expect(await store.activeByThread('t-none')).toBeNull();
    expect(await store.childrenByParent('r-read')).toEqual(children);
    expect(await store.childrenByParent('r-none')).toEqual([]);

    const lists: Array<[Promise<RunRecord[]>, RunRecord[]]> = [
      [store.listClaimable(), selectOf(claimableWhere(), claimOrder, L)],
      [store.listClaimable({ limit: 2 }), selectOf(claimableWhere(), claimOrder, 2)],
      [store.listClaimable({ before }), selectOf(claimableWhere(before), claimOrder, L)],
      [store.listDueTimers({ now: dueNow }), selectOf(dueWhere(dueNow), dueOrder, L)],
      [store.listDueTimers({ now: dueNow, limit: 1 }), selectOf(dueWhere(dueNow), dueOrder, 1)],
      [store.listWaitingAwait(), selectOf(waitingWhere(), updatedOrder, L)],
      [store.listWaitingAwait({ limit: 1 }), selectOf(waitingWhere(), updatedOrder, 1)],
      [
        store.listStaleRunning({ now: STALE_NOW }),
        selectOf(staleWhere(STALE_NOW), updatedOrder, L),
      ],
      [
        store.listStaleRunning({ now: STALE_NOW, limit: 2 }),
        selectOf(staleWhere(STALE_NOW), updatedOrder, 2),
      ],
    ];
    for (const [actual, expected] of lists) {
      expect(await actual).toEqual(expected);
    }

    expect(await store.listClaimable({ before: '2999-01-01T00:00:00.000Z' })).toEqual([]);
    expect(await store.listDueTimers({ now: 0 })).toEqual([]);
    expect(await store.listStaleRunning({ now: 0 })).toEqual([]);
    fixture.sqlite.exec('UPDATE runs SET wake_key = NULL');
    expect(await store.listWaitingAwait()).toEqual([]);
  });

  test('org scope isolates runs, events, and worker claims in one database', async () => {
    insertThreadWithDrizzle(fixture, 'thread-a', ORG_ID);
    insertThreadWithDrizzle(fixture, 'thread-b', OTHER_ORG_ID);
    insertRunWithDrizzle(fixture, 'run-a', 'thread-a', ORG_ID);
    insertRunWithDrizzle(fixture, 'run-b', 'thread-b', OTHER_ORG_ID);
    const eventsA = new SqliteRunEventStore({
      session: runStoreSessionOf(sessionOfOrg(fixture.handle, ORG_ID)),
      orgId: ORG_ID,
      transactions: transactionStoreOf(sessionOfOrg(fixture.handle, ORG_ID)),
      checkpoints: new PendingCheckpointStore(ORG_ID),
    });
    const eventsB = new SqliteRunEventStore({
      session: runStoreSessionOf(sessionOfOrg(fixture.handle, OTHER_ORG_ID)),
      orgId: OTHER_ORG_ID,
      transactions: transactionStoreOf(sessionOfOrg(fixture.handle, OTHER_ORG_ID)),
      checkpoints: new PendingCheckpointStore(OTHER_ORG_ID),
    });
    try {
      await eventsA.appendForThread('thread-a', 'run-a', [{ type: 'user', text: 'a' }]);
      await eventsB.appendForThread('thread-b', 'run-b', [{ type: 'user', text: 'b' }]);
      const lifecycleA = runLifecycleOf(fixture, ORG_ID);
      const lifecycleB = runLifecycleOf(fixture, OTHER_ORG_ID);

      expect((await lifecycleA.get('run-a'))?.runId).toBe('run-a');
      expect(await lifecycleA.get('run-b')).toBeNull();
      expect((await lifecycleB.get('run-b'))?.runId).toBe('run-b');
      expect(await lifecycleB.get('run-a')).toBeNull();
      expect(await lifecycleA.activeByThread('thread-b')).toBeNull();
      expect((await lifecycleB.activeByThread('thread-b'))?.runId).toBe('run-b');
      expect(await lifecycleB.activeByThread('thread-a')).toBeNull();

      expect((await eventsA.listByRun('run-a')).map((event) => event.threadSeq)).toEqual([1]);
      expect(await eventsA.listByRun('run-b')).toEqual([]);
      expect((await eventsB.listByRun('run-b')).map((event) => event.threadSeq)).toEqual([1]);
      expect(await eventsB.listByRun('run-a')).toEqual([]);
      expect(await eventsA.listByThread('thread-b')).toEqual([]);
      expect(await eventsB.listByThread('thread-a')).toEqual([]);
      expect(await eventsA.eventAt('thread-b', 1)).toBeNull();
      expect(await eventsB.eventAt('thread-a', 1)).toBeNull();

      await fixture.kysely
        .updateTable('runs')
        .set({ updated_at: new Date(STALE_NOW - 2 * DEFAULT_STALE_RUN_GRACE_MS).toISOString() })
        .execute();

      await fixture.kysely
        .insertInto('event_claims')
        .values({
          run_id: 'run-a',
          org_id: OTHER_ORG_ID,
          node_id: 'node-foreign',
          lease_until: new Date(STALE_NOW + 60_000).toISOString(),
          token: 'token-foreign',
          done_at: null,
        })
        .execute();

      const staleA = await lifecycleA.listStaleRunning({ now: STALE_NOW });
      const staleB = await lifecycleB.listStaleRunning({ now: STALE_NOW });
      expect(staleA.map((record) => record.runId)).toEqual(['run-a']);
      expect(staleB.map((record) => record.runId)).toEqual(['run-b']);

      const orgs = await fixture.kysely
        .selectFrom('runs')
        .select('org_id')
        .orderBy('run_id')
        .execute();
      expect(orgs.map((row) => row.org_id)).toEqual([ORG_ID, OTHER_ORG_ID]);
    } finally {
      await eventsA.close();
      await eventsB.close();
    }
  });

  test('claim and lease renewal match their drizzle writes', async () => {
    seedLifecycleRows(fixture);
    const store = runLifecycleOf(fixture);
    const transactions = transactionStoreOf(sessionOfOrg(fixture.handle, ORG_ID));
    const inTx = <T>(work: () => Promise<T>): Promise<T> =>
      transactions.runInTransaction(ORG_ID, work);
    const claimStart = Date.now();
    const claimed = await inTx(() => store.claim('r-claim-k', 'i9', 5000));
    const claimEnd = Date.now();
    const drizzleClaimed = oracleClaim(fixture, 'r-claim-d', 'i9', 5000);
    expect(claimed).toMatchObject({ status: 'running', leaseInstanceId: 'i9', leaseEpoch: 5 });
    expect(drizzleClaimed).toMatchObject({
      status: 'running',
      leaseInstanceId: 'i9',
      leaseEpoch: 5,
    });
    expect(claimed?.leaseExpiresAt).toBeGreaterThanOrEqual(claimStart + 5000);
    expect(claimed?.leaseExpiresAt).toBeLessThanOrEqual(claimEnd + 5000);
    expect(await inTx(() => store.claim('r-taken', 'i9', 5000))).toBeNull();
    expect(oracleClaim(fixture, 'r-taken', 'i9', 5000)).toBeNull();

    const renewStart = Date.now();
    expect(await inTx(() => store.renewLease('r-renew-k', 'i1', 7000))).toBe(true);
    expect(oracleRenewLease(fixture, 'r-renew-d', 'i1', 7000)).toBe(true);
    expect(getOf('r-renew-k')?.leaseExpiresAt).toBeGreaterThanOrEqual(renewStart + 7000);
    expect(await inTx(() => store.renewLease('r-renew-k', 'i2', 7000))).toBe(false);
    expect(oracleRenewLease(fixture, 'r-renew-d', 'i2', 7000)).toBe(false);
  });
});
