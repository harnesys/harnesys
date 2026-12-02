import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import type { SessionEvent } from 'harnesys';
import { ensureOrgSchema } from '../org-sqlite/org-sql-ensure.ts';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import * as schema from '../org-sqlite/schema/index.ts';
import { runsTable, threadsTable } from '../org-sqlite/schema/index.ts';
import { observeThreadErrors } from './observe-thread-errors.ts';

function setup(): OrgSqliteDb {
  const sqlite = new Database(':memory:');
  ensureOrgSchema((sql) => sqlite.exec(sql));
  const db = drizzle(sqlite, { schema });
  db.insert(threadsTable)
    .values({
      id: 'thread-1',
      orgId: 'org-1',
      title: 't',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      lastReadAt: new Date().toISOString(),
    })
    .run();
  return db;
}

function insertRun(db: OrgSqliteDb, runId: string, parentRunId: string | null): void {
  const now = new Date().toISOString();
  db.insert(runsTable)
    .values({
      runId,
      orgId: 'org-1',
      threadId: 'thread-1',
      agentName: 'a',
      status: 'running',
      parentRunId,
      createdAt: now,
      updatedAt: now,
    })
    .run();
}

describe('observeThreadErrors', () => {
  test('surfaces every recognized event in a batch, not only the first', () => {
    const db = setup();
    const events = [
      { type: 'run.failed', runId: 'run-1', seq: 1, message: 'boom' },
      { type: 'done', runId: 'run-1', seq: 2 },
    ] as SessionEvent[];
    const observed = observeThreadErrors(db, 'thread-1', 'run-1', events);
    expect(observed.map((event) => event.type)).toEqual(['failed', 'finished']);
  });

  test('records lastError for a failed run', () => {
    const db = setup();
    observeThreadErrors(db, 'thread-1', 'run-1', [
      { type: 'run.failed', runId: 'run-1', seq: 1, message: 'boom' },
    ] as SessionEvent[]);
    const row = db.select().from(threadsTable).get();
    expect(row?.metadata).toContain('"message":"boom"');
  });

  test('ignores child runs: their failure is not a thread failure', () => {
    const db = setup();
    insertRun(db, 'run-root', null);
    insertRun(db, 'run-child', 'run-root');
    const observed = observeThreadErrors(db, 'thread-1', 'run-child', [
      { type: 'run.failed', runId: 'run-child', seq: 1, message: 'delegated_ask' },
      { type: 'done', runId: 'run-child', seq: 2 },
    ] as SessionEvent[]);
    expect(observed).toEqual([]);
    const row = db.select().from(threadsTable).get();
    expect(row?.metadata ?? '').not.toContain('delegated_ask');
  });
});
