import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import type { SessionEvent } from 'harnesys';
import { ImmediateRunEventStore } from '../memory/immediate-run-events.ts';
import {
  CREATE_RUN_EVENTS_SQL,
  CREATE_RUNS_SQL,
  CREATE_THREADS_SQL,
} from '../org-sqlite/org-sql.ts';
import * as schema from '../org-sqlite/schema/index.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import { SqliteRunEventStore } from './sqlite-run-events.adapter.ts';

const THREAD_ID = 'thread-1';
const RUN_ID = 'run-1';
const OTHER_THREAD_ID = 'thread-2';
const OTHER_RUN_ID = 'run-2';
const AT = '2026-11-05T00:00:00.000Z';

interface Harness {
  store: SqliteRunEventStore;
  immediate: ImmediateRunEventStore;
  sqlite: Database;
}

interface EventRow {
  seq: number;
  type: string;
  text: string | null;
}

const openHarnesses: Harness[] = [];

function harnessOf(): Harness {
  const sqlite = new Database(':memory:');
  sqlite.exec('PRAGMA foreign_keys = OFF');
  sqlite.exec(CREATE_THREADS_SQL);
  sqlite.exec(CREATE_RUNS_SQL);
  sqlite.exec(CREATE_RUN_EVENTS_SQL);
  insertThread(sqlite, THREAD_ID);
  insertThread(sqlite, OTHER_THREAD_ID);
  insertRun(sqlite, RUN_ID, THREAD_ID);
  insertRun(sqlite, OTHER_RUN_ID, OTHER_THREAD_ID);
  const db = drizzle(sqlite, { schema });
  const kysely = createBunSqliteKysely<OrgDB>(sqlite);
  const harness: Harness = {
    store: new SqliteRunEventStore(db, kysely),
    immediate: new ImmediateRunEventStore(db, kysely),
    sqlite,
  };
  openHarnesses.push(harness);
  return harness;
}

function insertThread(sqlite: Database, threadId: string): void {
  sqlite
    .prepare(
      `INSERT INTO threads (id, org_id, title, created_at, updated_at, last_read_at)
       VALUES (?, 'org-1', 'thread', ?, ?, ?)`,
    )
    .run(threadId, AT, AT, AT);
}

function insertRun(sqlite: Database, runId: string, threadId: string): void {
  sqlite
    .prepare(
      `INSERT INTO runs (run_id, thread_id, agent_id, agent_name, status, created_at, updated_at)
       VALUES (?, ?, 'agent-1', 'Coder', 'running', ?, ?)`,
    )
    .run(runId, threadId, AT, AT);
}

function userEvent(text: string, clientEventId?: string): SessionEvent {
  return { type: 'user', text, ...(clientEventId === undefined ? {} : { clientEventId }) };
}

function seqEvent(text: string, seq: number): SessionEvent {
  return { type: 'user', text, seq };
}

function memoryEvent(): SessionEvent {
  return { type: 'memory', subtype: 'memory.consolidated' };
}

function stepEvent(engSeq: number, seq?: number): SessionEvent {
  return { type: 'user', text: 'step', engSeq, ...(seq === undefined ? {} : { seq }) };
}

function eventRows(sqlite: Database): EventRow[] {
  const rows = sqlite
    .prepare('SELECT seq, type, metadata FROM run_events ORDER BY seq')
    .all() as Array<{ seq: number; type: string; metadata: string | null }>;
  return rows.map((row) => {
    const metadata: { text?: unknown } = row.metadata === null ? {} : JSON.parse(row.metadata);
    return {
      seq: row.seq,
      type: row.type,
      text: typeof metadata.text === 'string' ? metadata.text : null,
    };
  });
}

function eventCount(sqlite: Database): number {
  const row = sqlite.prepare('SELECT COUNT(*) AS n FROM run_events').get();
  return row === null || typeof row !== 'object' || !('n' in row) ? 0 : Number(row.n);
}

function lastSeqOf(sqlite: Database, runId: string): number {
  const row = sqlite.prepare('SELECT last_seq FROM runs WHERE run_id = ?').get(runId);
  return row === null || typeof row !== 'object' || !('last_seq' in row) ? 0 : Number(row.last_seq);
}

describe('RunEventGroupCommit', () => {
  afterEach(() => {
    for (const harness of openHarnesses.splice(0)) {
      harness.store.close();
      harness.immediate.close();
      harness.sqlite.close();
    }
  });

  test('flushes two ops of the same run in one transaction with sequential seqs', async () => {
    const { store, sqlite } = harnessOf();
    const first = store.append(RUN_ID, 0, [userEvent('one')]);
    const second = store.append(RUN_ID, 0, [userEvent('two')]);
    const [storedFirst, storedSecond] = await Promise.all([first, second]);
    expect(storedFirst?.[0]?.seq).toBe(1);
    expect(storedFirst?.[0]?.threadSeq).toBe(1);
    expect(storedSecond?.[0]?.seq).toBe(2);
    expect(storedSecond?.[0]?.threadSeq).toBe(2);
    expect(storedSecond?.[0]?.runId).toBe(RUN_ID);
    expect(eventRows(sqlite)).toEqual([
      { seq: 1, type: 'user', text: 'one' },
      { seq: 2, type: 'user', text: 'two' },
    ]);
    expect(lastSeqOf(sqlite, RUN_ID)).toBe(2);
  });

  test('rejects a stale lease epoch while another run in the same flush commits', async () => {
    const { store, sqlite } = harnessOf();
    const stale = store.append(RUN_ID, 7, [userEvent('stale')]);
    const fresh = store.append(OTHER_RUN_ID, 0, [userEvent('fresh')]);
    await expect(stale).rejects.toMatchObject({
      code: 'lease_stale',
      message: `run ${RUN_ID} not executable by epoch 7`,
    });
    const stored = await fresh;
    expect(stored?.[0]?.seq).toBe(1);
    expect(eventCount(sqlite)).toBe(1);
  });

  test('a duplicate clientEventId in the same flush returns the existing event', async () => {
    const { store, sqlite } = harnessOf();
    const first = store.append(RUN_ID, 0, [userEvent('one', 'client-1')]);
    const second = store.append(RUN_ID, 0, [userEvent('duplicate', 'client-1')]);
    const [storedFirst, storedSecond] = await Promise.all([first, second]);
    expect(storedFirst?.[0]?.threadSeq).toBe(1);
    expect(JSON.stringify(storedSecond?.[0])).toBe(JSON.stringify(storedFirst?.[0]));
    expect(eventCount(sqlite)).toBe(1);
  });

  test('a replayed event with the same seq and payload resolves to the stored row', async () => {
    const { store, sqlite } = harnessOf();
    const [first] = await store.appendForThread(THREAD_ID, RUN_ID, [seqEvent('one', 4)]);
    const [replay] = await store.appendForThread(THREAD_ID, RUN_ID, [seqEvent('one', 4)]);
    expect(first?.seq).toBe(4);
    expect(JSON.stringify(replay)).toBe(JSON.stringify(first));
    expect(eventCount(sqlite)).toBe(1);
    expect(lastSeqOf(sqlite, RUN_ID)).toBe(4);
  });

  test('a pre-assigned seq taken by a different event in the same flush rejects that op', async () => {
    const { store, sqlite } = harnessOf();
    const first = store.appendForThread(THREAD_ID, RUN_ID, [seqEvent('one', 11)]);
    const second = store.appendForThread(THREAD_ID, RUN_ID, [seqEvent('different', 11)]);
    const [firstResult, secondResult] = await Promise.allSettled([first, second]);
    expect(firstResult).toMatchObject({ status: 'fulfilled' });
    expect(secondResult).toMatchObject({
      status: 'rejected',
      reason: { code: 'run_event_seq_conflict' },
    });
    expect(eventRows(sqlite)).toEqual([{ seq: 11, type: 'user', text: 'one' }]);
    expect(lastSeqOf(sqlite, RUN_ID)).toBe(11);
  });

  test('a failing op rejects alone while a sibling op for the same run commits', async () => {
    const { store, sqlite } = harnessOf();
    const bad = store.appendForThread('missing-thread', RUN_ID, [userEvent('bad')]);
    const good = store.appendForThread(THREAD_ID, RUN_ID, [userEvent('good')]);
    await expect(bad).rejects.toThrow('thread not found: missing-thread');
    const stored = await good;
    expect(stored?.[0]).toMatchObject({ type: 'user', text: 'good', seq: 1 });
    expect(eventCount(sqlite)).toBe(1);
  });

  test('an append whose pre-assigned seq is taken by a stored event gets a fresh seq', async () => {
    const { store, immediate, sqlite } = harnessOf();
    const assigned = store.next(RUN_ID);
    expect(assigned).toBe(1);
    await immediate.appendForThread(THREAD_ID, RUN_ID, [memoryEvent()]);
    const stored = await store.append(RUN_ID, 0, [seqEvent('journal', assigned)]);
    expect(stored?.[0]).toMatchObject({ type: 'user', text: 'journal', seq: 2 });
    expect(eventRows(sqlite)).toEqual([
      { seq: 1, type: 'memory', text: null },
      { seq: 2, type: 'user', text: 'journal' },
    ]);
    expect(lastSeqOf(sqlite, RUN_ID)).toBe(2);
  });

  test('a lease append at a seq taken by the same event with a different engSeq is not fused', async () => {
    const { store, immediate } = harnessOf();
    const assigned = store.next(RUN_ID);
    expect(assigned).toBe(1);
    const [earlier] = await immediate.appendForThread(THREAD_ID, RUN_ID, [stepEvent(1)]);
    expect(earlier).toMatchObject({ type: 'user', text: 'step', seq: 1, engSeq: 1 });
    const stored = await store.append(RUN_ID, 0, [stepEvent(2, assigned)]);
    expect(stored?.[0]).toMatchObject({ type: 'user', text: 'step', seq: 2, engSeq: 2 });
    const rows = await store.listByRun(RUN_ID);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ type: 'user', text: 'step', seq: 1, engSeq: 1 });
    expect(rows[1]).toMatchObject({ type: 'user', text: 'step', seq: 2, engSeq: 2 });
  });

  test('an appendForThread whose seq is taken by a different stored event rejects', async () => {
    const { store, sqlite } = harnessOf();
    const [first] = await store.appendForThread(THREAD_ID, RUN_ID, [seqEvent('one', 3)]);
    expect(first?.seq).toBe(3);
    await expect(
      store.appendForThread(THREAD_ID, RUN_ID, [seqEvent('different', 3)]),
    ).rejects.toMatchObject({
      code: 'run_event_seq_conflict',
      message: `run ${RUN_ID} seq 3 is taken by a different event`,
    });
    expect(eventRows(sqlite)).toEqual([{ seq: 3, type: 'user', text: 'one' }]);
    expect(lastSeqOf(sqlite, RUN_ID)).toBe(3);
  });
});
