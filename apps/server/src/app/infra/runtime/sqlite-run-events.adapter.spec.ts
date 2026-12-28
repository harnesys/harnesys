import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import type { PendingSessionEvent } from 'harnesys';
import {
  CREATE_RUN_EVENTS_SQL,
  CREATE_RUNS_SQL,
  CREATE_THREAD_LOG_DELETIONS_SQL,
  CREATE_THREADS_SQL,
} from '../org-sqlite/org-sql.ts';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import * as schema from '../org-sqlite/schema/index.ts';
import type { SqliteOrgSession } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import { transactionStoreOf } from '../persistence/sqlite/persistence-session.fixture.ts';
import { PendingCheckpointStore } from './pending-checkpoint.store.ts';
import { runStoreSessionOf } from './run-append-context.ts';
import { SqliteRunEventStore } from './sqlite-run-events.adapter.ts';

const PARENT_AGENT_ID = 'genie-agent';
const DELEGATE_ID = 'delegate-agent';
const THREAD_ID = 'thread-1';
const RUN_ID = 'run-1';

function storeOf(): SqliteRunEventStore {
  return storeWithDbOf().store;
}

function storeWithDbOf(): { store: SqliteRunEventStore; db: Database; orm: OrgSqliteDb } {
  const sqlite = new Database(':memory:');
  sqlite.exec('PRAGMA foreign_keys = OFF');
  sqlite.exec(CREATE_THREADS_SQL);
  sqlite.exec(CREATE_RUNS_SQL);
  sqlite.exec(CREATE_RUN_EVENTS_SQL);
  sqlite.exec(CREATE_THREAD_LOG_DELETIONS_SQL);
  sqlite
    .prepare(
      `INSERT INTO threads (id, org_id, title, created_at, updated_at)
       VALUES (?, 'org-1', 'thread', ?, ?)`,
    )
    .run(THREAD_ID, '2026-11-05T00:00:00.000Z', '2026-11-05T00:00:00.000Z');
  sqlite
    .prepare(
      `INSERT INTO runs (run_id, org_id, thread_id, agent_id, agent_name, status, created_at, updated_at)
       VALUES (?, 'org-1', ?, ?, 'Genie', 'running', ?, ?)`,
    )
    .run(
      RUN_ID,
      THREAD_ID,
      PARENT_AGENT_ID,
      '2026-11-05T00:00:00.000Z',
      '2026-11-05T00:00:00.000Z',
    );
  const orm = drizzle(sqlite, { schema });
  const kysely = createBunSqliteKysely<OrgDB>(sqlite);
  const session: SqliteOrgSession = {
    orgId: 'org-1',
    dialect: 'sqlite',
    db: orm,
    sqlite,
    kysely,
    kyselyReader: kysely,
  };
  return {
    store: new SqliteRunEventStore({
      session: runStoreSessionOf(session),
      orgId: 'org-1',
      transactions: transactionStoreOf(session),
      checkpoints: new PendingCheckpointStore('org-1'),
    }),
    db: sqlite,
    orm,
  };
}

describe('SqliteRunEventStore agent events', () => {
  test('keeps the delegate agentId of agent.failed instead of the run agent', async () => {
    const store = storeOf();
    const pending: PendingSessionEvent = {
      type: 'agent.failed',
      agentId: DELEGATE_ID,
      spawnId: 'spawn-1',
      code: 'unknown_path',
      message: 'boom',
    } as PendingSessionEvent;
    const [stored] = await store.appendForThread(THREAD_ID, RUN_ID, [pending]);
    expect(stored?.agentId).toBe(DELEGATE_ID);
  });

  test('keeps the delegate agentName of agent.completed when read back', async () => {
    const store = storeOf();
    const pending = {
      type: 'agent.completed',
      agentId: DELEGATE_ID,
      agentName: 'Spawn Tester 1',
      spawnId: 'spawn-1',
    } as PendingSessionEvent;
    await store.appendForThread(THREAD_ID, RUN_ID, [pending]);
    const events = await store.tail(RUN_ID, 0);
    const completed = events.find((ev) => ev.type === 'agent.completed');
    expect(completed?.agentId).toBe(DELEGATE_ID);
    expect(completed?.agentName).toBe('Spawn Tester 1');
  });
});

describe('SqliteRunEventStore truncation', () => {
  test('records a closed deletion range that stops at the removed tail', async () => {
    const { store, db } = storeWithDbOf();
    await store.appendForThread(THREAD_ID, RUN_ID, [
      { type: 'user', text: 'one' },
      { type: 'user', text: 'two' },
      { type: 'user', text: 'three' },
    ] as PendingSessionEvent[]);
    const result = await store.truncateThreadFrom(THREAD_ID, 2);
    expect(result.lastThreadSeq).toBe(3);
    const row = db
      .prepare(
        'SELECT from_thread_seq, to_thread_seq FROM thread_log_deletions WHERE thread_id = ?',
      )
      .get(THREAD_ID);
    expect(row).toEqual({ from_thread_seq: 2, to_thread_seq: 3 });
  });
});

describe('SqliteRunEventStore kysely reads', () => {
  const userEvents: PendingSessionEvent[] = [
    { type: 'user', text: 'one' },
    { type: 'user', text: 'two' },
    { type: 'user', text: 'three' },
  ];

  test('tail returns the events after fromSeq ordered by seq with agent metadata', async () => {
    const { store } = storeWithDbOf();
    await store.appendForThread(THREAD_ID, RUN_ID, userEvents);
    const events = await store.tail(RUN_ID, 1);
    expect(events).toEqual([
      {
        agentId: PARENT_AGENT_ID,
        agentName: 'Genie',
        type: 'user',
        text: 'two',
        at: expect.any(Number),
        seq: 2,
        runId: RUN_ID,
        threadSeq: 2,
        conversational: true,
      },
      {
        agentId: PARENT_AGENT_ID,
        agentName: 'Genie',
        type: 'user',
        text: 'three',
        at: expect.any(Number),
        seq: 3,
        runId: RUN_ID,
        threadSeq: 3,
        conversational: true,
      },
    ]);
  });

  test('latestSeq returns the persisted run seq and zero for an unknown run', async () => {
    const { store } = storeWithDbOf();
    await store.appendForThread(THREAD_ID, RUN_ID, userEvents);
    expect(await store.latestSeq(RUN_ID)).toBe(3);
    expect(await store.latestSeq('run-missing')).toBe(0);
  });

  test('listByRun returns every event of the run ordered by seq', async () => {
    const { store } = storeWithDbOf();
    await store.appendForThread(THREAD_ID, RUN_ID, [
      { type: 'run.started', attempt: 1 },
      { type: 'user', text: 'hello' },
    ]);
    const events = await store.listByRun(RUN_ID);
    expect(events).toEqual([
      {
        agentId: PARENT_AGENT_ID,
        agentName: 'Genie',
        type: 'run.started',
        attempt: 1,
        at: expect.any(Number),
        seq: 1,
        runId: RUN_ID,
        threadSeq: 1,
        conversational: false,
      },
      {
        agentId: PARENT_AGENT_ID,
        agentName: 'Genie',
        type: 'user',
        text: 'hello',
        at: expect.any(Number),
        seq: 2,
        runId: RUN_ID,
        threadSeq: 2,
        conversational: true,
      },
    ]);
  });

  test('listByThread orders by threadSeq and keeps rows without a run', async () => {
    const { store, orm } = storeWithDbOf();
    await store.appendForThread(THREAD_ID, RUN_ID, userEvents.slice(0, 2));
    orm
      .insert(schema.runEventsTable)
      .values({
        orgId: 'org-1',
        threadId: THREAD_ID,
        threadSeq: 3,
        runId: null,
        seq: null,
        type: 'user',
        timestamp: Date.now(),
        metadata: JSON.stringify({ type: 'user', text: 'orphan' }),
        conversational: 1,
      })
      .run();
    const events = await store.listByThread(THREAD_ID);
    expect(events).toEqual([
      {
        agentId: PARENT_AGENT_ID,
        agentName: 'Genie',
        type: 'user',
        text: 'one',
        at: expect.any(Number),
        seq: 1,
        runId: RUN_ID,
        threadSeq: 1,
        conversational: true,
      },
      {
        agentId: PARENT_AGENT_ID,
        agentName: 'Genie',
        type: 'user',
        text: 'two',
        at: expect.any(Number),
        seq: 2,
        runId: RUN_ID,
        threadSeq: 2,
        conversational: true,
      },
      { type: 'user', text: 'orphan', at: expect.any(Number), threadSeq: 3, conversational: true },
    ]);
  });

  test('eventAt returns the event at threadSeq and null for a missing seq', async () => {
    const { store } = storeWithDbOf();
    await store.appendForThread(THREAD_ID, RUN_ID, userEvents);
    expect(await store.eventAt(THREAD_ID, 2)).toEqual({
      agentId: PARENT_AGENT_ID,
      agentName: 'Genie',
      type: 'user',
      text: 'two',
      at: expect.any(Number),
      seq: 2,
      runId: RUN_ID,
      threadSeq: 2,
      conversational: true,
    });
    expect(await store.eventAt(THREAD_ID, 99)).toBeNull();
  });

  test('hasRun reports run events only, not the runs row', async () => {
    const { store } = storeWithDbOf();
    expect(await store.hasRun(RUN_ID)).toBe(false);
    expect(await store.hasRun('run-missing')).toBe(false);
    await store.appendForThread(THREAD_ID, RUN_ID, userEvents.slice(0, 1));
    expect(await store.hasRun(RUN_ID)).toBe(true);
  });

  test('bounds seqByRun with LRU eviction and falls back to DB on cache miss', async () => {
    const sqlite = new Database(':memory:');
    sqlite.exec('PRAGMA foreign_keys = OFF');
    sqlite.exec(CREATE_THREADS_SQL);
    sqlite.exec(CREATE_RUNS_SQL);
    sqlite.exec(CREATE_RUN_EVENTS_SQL);
    sqlite.exec(CREATE_THREAD_LOG_DELETIONS_SQL);
    sqlite
      .prepare(
        `INSERT INTO threads (id, org_id, title, created_at, updated_at)
         VALUES (?, 'org-1', 'thread', ?, ?)`,
      )
      .run(THREAD_ID, '2026-11-05T00:00:00.000Z', '2026-11-05T00:00:00.000Z');
    for (const runId of ['run-a', 'run-b', 'run-c']) {
      sqlite
        .prepare(
          `INSERT INTO runs (run_id, org_id, thread_id, agent_id, agent_name, status, created_at, updated_at)
           VALUES (?, 'org-1', ?, ?, 'Genie', 'completed', ?, ?)`,
        )
        .run(
          runId,
          THREAD_ID,
          PARENT_AGENT_ID,
          '2026-11-05T00:00:00.000Z',
          '2026-11-05T00:00:00.000Z',
        );
    }
    const orm = drizzle(sqlite, { schema });
    const kysely = createBunSqliteKysely<OrgDB>(sqlite);
    const session: SqliteOrgSession = {
      orgId: 'org-1',
      dialect: 'sqlite',
      db: orm,
      sqlite,
      kysely,
      kyselyReader: kysely,
    };
    const store = new SqliteRunEventStore({
      session: runStoreSessionOf(session),
      orgId: 'org-1',
      transactions: transactionStoreOf(session),
      checkpoints: new PendingCheckpointStore('org-1'),
      maxCachedRuns: 2,
    });

    await store.appendForThread(THREAD_ID, 'run-a', userEvents);
    await store.appendForThread(THREAD_ID, 'run-b', userEvents.slice(0, 1));
    await store.appendForThread(THREAD_ID, 'run-c', userEvents.slice(0, 1));

    // run-a was evicted from the 2-entry cache, so next('run-a') reloads lastSeq=3 from DB and returns 4.
    expect(store.next('run-a')).toBe(userEvents.length + 1);
    sqlite.close();
  });
});
