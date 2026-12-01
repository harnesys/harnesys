import { SQLiteError } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { and, asc, desc, eq, inArray, isNull, type SQL } from 'drizzle-orm';
import { RUN_NON_TERMINAL, type RunRecord } from 'harnesys';
import type { RunRow } from '../../org-sqlite/schema/index.ts';
import * as schema from '../../org-sqlite/schema/index.ts';
import { DEFAULT_LIST_LIMIT } from '../../runtime/sqlite-run-lifecycle.adapter.ts';
import { rowToRecord } from '../../runtime/sqlite-run-records.ts';
import type { Fixture } from './kysely-parity.fixture.ts';
import {
  claimableWhere,
  dueWhere,
  eventValues,
  insertRunEventWithDrizzle,
  insertRunWithDrizzle,
  insertThreadWithDrizzle,
  journalMode,
  NOW,
  openFixture,
  oracleClaim,
  oracleRenewLease,
  RUN_COLUMNS,
  RUN_EVENT_COLUMNS,
  recordStatements,
  runLifecycleOf,
  runValues,
  seedLifecycleRows,
  staleWhere,
  THREAD_COLUMNS,
  TIMESTAMP,
  threadValues,
  waitingWhere,
} from './kysely-parity.fixture.ts';

let fixture: Fixture;

beforeEach(() => {
  fixture = openFixture();
});

afterEach(() => {
  fixture.sqlite.close();
});

describe('kysely and drizzle parity', () => {
  test('drizzle writes are read back through kysely in the same tick', async () => {
    insertThreadWithDrizzle(fixture, 'thread-1');
    insertRunWithDrizzle(fixture, 'run-1', 'thread-1');
    insertRunEventWithDrizzle(fixture, 1, 1);
    insertRunEventWithDrizzle(fixture, 2, 0);

    const thread = await fixture.kysely
      .selectFrom('threads')
      .selectAll()
      .where('id', '=', 'thread-1')
      .executeTakeFirstOrThrow();
    const run = await fixture.kysely
      .selectFrom('runs')
      .selectAll()
      .where('run_id', '=', 'run-1')
      .executeTakeFirstOrThrow();
    const events = await fixture.kysely
      .selectFrom('run_events')
      .selectAll()
      .where('thread_id', '=', 'thread-1')
      .orderBy('thread_seq')
      .execute();

    expect(thread.policy).toBe('{"version":1}');
    expect(thread.metadata).toBe('{}');
    expect(thread.inherited_event_count).toBe('0');
    expect(typeof thread.policy).toBe('string');
    expect(JSON.parse(thread.policy)).toEqual({ version: 1 });
    expect(thread.created_at).toBe(NOW);
    expect(thread.last_thread_seq).toBe(0);
    expect(thread.conversation_count).toBe(0);
    expect(thread.auto_reply_agent_id).toBeNull();

    expect(run.agent_id).toBeNull();
    expect(run.wait_fire_at).toBeNull();
    expect(run.attempt).toBe(1);
    expect(run.lease_epoch).toBe(0);
    expect(run.last_seq).toBe(0);
    expect(run.via).toBe('direct');
    expect(run.status).toBe('running');

    expect(events).toHaveLength(2);
    expect(events[0]?.conversational).toBe(1);
    expect(events[1]?.conversational).toBe(0);
    expect(events[0]?.timestamp).toBe(TIMESTAMP);
    expect(events[0]?.metadata).toBe(JSON.stringify({ agentName: 'coder' }));
    expect(typeof events[0]?.metadata).toBe('string');
  });

  test('kysely writes return ddl defaults and are read back through drizzle', async () => {
    const thread = await fixture.kysely
      .insertInto('threads')
      .values(threadValues('thread-2'))
      .returningAll()
      .executeTakeFirstOrThrow();
    const run = await fixture.kysely
      .insertInto('runs')
      .values(runValues('run-2', 'thread-2'))
      .returningAll()
      .executeTakeFirstOrThrow();
    const event = await fixture.kysely
      .insertInto('run_events')
      .values(eventValues('thread-2', 1))
      .returningAll()
      .executeTakeFirstOrThrow();

    expect(Object.keys(thread).sort()).toEqual(THREAD_COLUMNS.toSorted());
    expect(Object.keys(run).sort()).toEqual(RUN_COLUMNS.toSorted());
    expect(Object.keys(event).sort()).toEqual(RUN_EVENT_COLUMNS.toSorted());
    expect(thread.kind).toBe('chat');
    expect(thread.policy).toBe('{"version":1}');
    expect(thread.metadata).toBe('{}');
    expect(thread.last_thread_seq).toBe(0);
    expect(thread.conversation_count).toBe(0);
    expect(thread.inherited_event_count).toBe('0');
    expect(run.attempt).toBe(1);
    expect(run.lease_epoch).toBe(0);
    expect(run.last_seq).toBe(0);
    expect(run.via).toBe('direct');
    expect(event.conversational).toBe(0);
    expect(event.client_event_id).toBeNull();

    const drizzleThread = fixture.db
      .select()
      .from(schema.threadsTable)
      .where(eq(schema.threadsTable.id, 'thread-2'))
      .get();
    const drizzleRun = fixture.db
      .select()
      .from(schema.runsTable)
      .where(eq(schema.runsTable.runId, 'run-2'))
      .get();
    const drizzleEvent = fixture.db
      .select()
      .from(schema.runEventsTable)
      .where(eq(schema.runEventsTable.threadId, 'thread-2'))
      .get();

    expect(drizzleThread?.kind).toBe('chat');
    expect(drizzleThread?.policy).toBe('{"version":1}');
    expect(drizzleThread?.lastThreadSeq).toBe(0);
    expect(drizzleThread?.conversationCount).toBe(0);
    expect(drizzleRun?.attempt).toBe(1);
    expect(drizzleRun?.via).toBe('direct');
    expect(drizzleRun?.agentId).toBeNull();
    expect(drizzleEvent?.conversational).toBe(0);
    expect(drizzleEvent?.runId).toBeNull();
    expect(drizzleEvent?.seq).toBeNull();
    expect(drizzleEvent?.timestamp).toBe(TIMESTAMP);
    expect(drizzleEvent?.metadata).toBe(JSON.stringify({ agentName: 'coder' }));
  });

  test('transactions report BEGIN IMMEDIATE, COMMIT and ROLLBACK and keep journal_mode', async () => {
    const before = journalMode(fixture);
    const recorder = recordStatements(fixture.sqlite);
    try {
      await fixture.kysely.transaction().execute(async (trx) => {
        await trx.insertInto('threads').values(threadValues('thread-tx')).execute();
      });
      await expect(
        fixture.kysely.transaction().execute(async (trx) => {
          await trx.insertInto('threads').values(threadValues('thread-rollback')).execute();
          throw new Error('controlled rollback');
        }),
      ).rejects.toThrow('controlled rollback');
    } finally {
      recorder.restore();
    }

    expect(recorder.statements).toContain('BEGIN IMMEDIATE');
    expect(recorder.statements).toContain('COMMIT');
    expect(recorder.statements).toContain('ROLLBACK');
    expect(journalMode(fixture)).toBe(before);
    expect(fixture.sqlite.inTransaction).toBe(false);

    const committed = await fixture.kysely
      .selectFrom('threads')
      .select('id')
      .where('id', '=', 'thread-tx')
      .executeTakeFirst();
    const rolledBack = await fixture.kysely
      .selectFrom('threads')
      .select('id')
      .where('id', '=', 'thread-rollback')
      .executeTakeFirst();
    expect(committed?.id).toBe('thread-tx');
    expect(rolledBack).toBeUndefined();
  });

  test('savepoints roll back and release independently of the outer transaction', async () => {
    const recorder = recordStatements(fixture.sqlite);
    try {
      const trx = await fixture.kysely.startTransaction().execute();
      try {
        await trx.insertInto('threads').values(threadValues('thread-keeper')).execute();
        const rolledBack = await trx.savepoint('parity').execute();
        await rolledBack.insertInto('threads').values(threadValues('thread-discarded')).execute();
        await rolledBack.rollbackToSavepoint('parity').execute();

        const released = await trx.savepoint('released').execute();
        await released.insertInto('threads').values(threadValues('thread-released')).execute();
        await released.releaseSavepoint('released').execute();
      } catch (error) {
        await trx.rollback().execute();
        throw error;
      }
      await trx.commit().execute();
    } finally {
      recorder.restore();
    }

    const ids = await fixture.kysely.selectFrom('threads').select('id').orderBy('id').execute();
    expect(ids.map((row) => row.id)).toEqual(['thread-keeper', 'thread-released']);
    expect(recorder.statements).toContain('SAVEPOINT "kysely_parity"');
    expect(recorder.statements).toContain('ROLLBACK TO SAVEPOINT "kysely_parity"');
    expect(recorder.statements).toContain('SAVEPOINT "kysely_released"');
    expect(recorder.statements).toContain('RELEASE SAVEPOINT "kysely_released"');
  });

  test('SQLiteError keeps its code through a kysely constraint violation', async () => {
    insertThreadWithDrizzle(fixture, 'thread-dup');

    let caught: unknown;
    try {
      await fixture.kysely.insertInto('threads').values(threadValues('thread-dup')).execute();
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(SQLiteError);
    if (!(caught instanceof SQLiteError)) {
      throw caught;
    }
    expect(caught.code).toBe('SQLITE_CONSTRAINT_PRIMARYKEY');
    expect(caught.errno).toBe(1555);
  });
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
  return recordOf(fixture.db.select().from(runs).where(eq(runs.runId, runId)).get());
}

function activeOf(threadId: string): RunRecord | null {
  const query = and(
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

  test('claim and lease renewal match their drizzle writes', async () => {
    seedLifecycleRows(fixture);
    const store = runLifecycleOf(fixture);
    const claimStart = Date.now();
    const claimed = await store.claim('r-claim-k', 'i9', 5000);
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
    expect(await store.claim('r-taken', 'i9', 5000)).toBeNull();
    expect(oracleClaim(fixture, 'r-taken', 'i9', 5000)).toBeNull();

    const renewStart = Date.now();
    expect(await store.renewLease('r-renew-k', 'i1', 7000)).toBe(true);
    expect(oracleRenewLease(fixture, 'r-renew-d', 'i1', 7000)).toBe(true);
    expect(getOf('r-renew-k')?.leaseExpiresAt).toBeGreaterThanOrEqual(renewStart + 7000);
    expect(await store.renewLease('r-renew-k', 'i2', 7000)).toBe(false);
    expect(oracleRenewLease(fixture, 'r-renew-d', 'i2', 7000)).toBe(false);
  });
});
