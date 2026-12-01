import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import type { SessionEvent } from 'harnesys';
import {
  CREATE_RUN_EVENTS_SQL,
  CREATE_RUNS_SQL,
  CREATE_THREADS_SQL,
} from '../org-sqlite/org-sql.ts';
import * as schema from '../org-sqlite/schema/index.ts';
import { SqliteRunEventStore } from './sqlite-run-events.adapter.ts';

const THREAD_ID = 'thread-1';
const RUN_ID = 'run-1';
const OTHER_THREAD_ID = 'thread-2';
const OTHER_RUN_ID = 'run-2';
const AT = '2026-11-05T00:00:00.000Z';

interface Harness {
  store: SqliteRunEventStore;
  sqlite: Database;
  queries: string[];
}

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
  const queries: string[] = [];
  const db = drizzle(sqlite, { schema, logger: { logQuery: (query) => queries.push(query) } });
  return { store: new SqliteRunEventStore(db), sqlite, queries };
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

function eventCount(sqlite: Database): number {
  const row = sqlite.prepare('SELECT COUNT(*) AS n FROM run_events').get();
  return row === null || typeof row !== 'object' || !('n' in row) ? 0 : Number(row.n);
}

describe('RunEventGroupCommit', () => {
  test('flushes two ops of the same run in one transaction with sequential seqs', async () => {
    const { store, sqlite, queries } = harnessOf();
    const first = store.append(RUN_ID, 0, [userEvent('one')]);
    const second = store.append(RUN_ID, 0, [userEvent('two')]);
    const [storedFirst, storedSecond] = await Promise.all([first, second]);
    expect(storedFirst?.[0]?.seq).toBe(1);
    expect(storedFirst?.[0]?.threadSeq).toBe(1);
    expect(storedSecond?.[0]?.seq).toBe(2);
    expect(storedSecond?.[0]?.threadSeq).toBe(2);
    expect(storedSecond?.[0]?.runId).toBe(RUN_ID);
    expect(queries.filter((query) => query.startsWith('savepoint'))).toHaveLength(1);
    expect(eventCount(sqlite)).toBe(2);
    store.close();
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
    store.close();
  });

  test('a duplicate clientEventId in the same flush returns the existing event', async () => {
    const { store, sqlite } = harnessOf();
    const first = store.append(RUN_ID, 0, [userEvent('one', 'client-1')]);
    const second = store.append(RUN_ID, 0, [userEvent('duplicate', 'client-1')]);
    const [storedFirst, storedSecond] = await Promise.all([first, second]);
    expect(storedFirst?.[0]?.threadSeq).toBe(1);
    expect(JSON.stringify(storedSecond?.[0])).toBe(JSON.stringify(storedFirst?.[0]));
    expect(eventCount(sqlite)).toBe(1);
    store.close();
  });
});
