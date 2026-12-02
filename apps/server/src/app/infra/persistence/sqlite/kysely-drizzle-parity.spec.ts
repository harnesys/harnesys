import { SQLiteError } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import * as schema from '../../org-sqlite/schema/index.ts';
import type { Fixture } from './kysely-parity.fixture.ts';
import {
  eventValues,
  insertRunEventWithDrizzle,
  insertRunWithDrizzle,
  insertThreadWithDrizzle,
  journalMode,
  NOW,
  ORG_ID,
  openFixture,
  RUN_COLUMNS,
  RUN_EVENT_COLUMNS,
  recordStatements,
  runValues,
  THREAD_COLUMNS,
  TIMESTAMP,
  threadValues,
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

    expect(run.org_id).toBe(ORG_ID);
    expect(run.agent_id).toBeNull();
    expect(run.wait_fire_at).toBeNull();
    expect(run.attempt).toBe(1);
    expect(run.lease_epoch).toBe(0);
    expect(run.last_seq).toBe(0);
    expect(run.via).toBe('direct');
    expect(run.status).toBe('running');

    expect(events).toHaveLength(2);
    expect(events[0]?.org_id).toBe(ORG_ID);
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
    expect(run.org_id).toBe(ORG_ID);
    expect(run.attempt).toBe(1);
    expect(run.lease_epoch).toBe(0);
    expect(run.last_seq).toBe(0);
    expect(run.via).toBe('direct');
    expect(event.org_id).toBe(ORG_ID);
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
