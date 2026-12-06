import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { runOrgMigrations } from './org-migrations.ts';
import { ensureOrgSchema } from './org-sql-ensure.ts';

const ORG_ID = 'org-locators';
const THREAD_ID = 'thread-locators';
const AT = '2026-12-06T00:00:00.000Z';

interface LocatorRow {
  run_id: string;
  status: string;
  start_thread_seq: number;
  end_thread_seq: number | null;
  root_run_id: string | null;
}

function openSchema(): Database {
  const sqlite = new Database(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  ensureOrgSchema(
    (sql) => sqlite.exec(sql),
    (sql) => sqlite.query(sql).all() as Array<{ name: string }>,
    ORG_ID,
  );
  sqlite
    .prepare(
      `INSERT INTO threads (id, org_id, title, created_at, updated_at)
       VALUES (?, ?, 'thread', ?, ?)`,
    )
    .run(THREAD_ID, ORG_ID, AT, AT);
  return sqlite;
}

function insertRun(sqlite: Database, runId: string, status: string, parentRunId?: string): void {
  sqlite
    .prepare(
      `INSERT INTO runs (
         run_id, org_id, thread_id, agent_name, status, parent_run_id, created_at, updated_at
       ) VALUES (?, ?, ?, 'agent', ?, ?, ?, ?)`,
    )
    .run(runId, ORG_ID, THREAD_ID, status, parentRunId ?? null, AT, AT);
}

function insertEvent(sqlite: Database, threadSeq: number, runId: string): void {
  sqlite
    .prepare(
      `INSERT INTO run_events (
         org_id, thread_id, thread_seq, run_id, seq, type, timestamp, metadata, conversational
       ) VALUES (?, ?, ?, ?, ?, 'user', 1, '{}', 0)`,
    )
    .run(ORG_ID, THREAD_ID, threadSeq, runId, threadSeq);
}

function locators(sqlite: Database): LocatorRow[] {
  return sqlite
    .query(
      `SELECT run_id, status, start_thread_seq, end_thread_seq, root_run_id
       FROM runs ORDER BY run_id`,
    )
    .all() as LocatorRow[];
}

describe('0056_run_thread_locators', () => {
  test('backfills start, end, and root locators and a second run is a no-op', () => {
    const sqlite = openSchema();
    try {
      insertRun(sqlite, 'run-root', 'completed');
      insertRun(sqlite, 'run-child', 'running', 'run-root');
      insertRun(sqlite, 'run-grand', 'completed', 'run-child');
      insertRun(sqlite, 'run-orphan', 'failed', 'run-missing');
      insertRun(sqlite, 'run-no-events', 'running');
      insertRun(sqlite, 'run-cycle-a', 'running', 'run-cycle-b');
      insertRun(sqlite, 'run-cycle-b', 'running', 'run-cycle-a');
      insertRun(sqlite, 'run-cycle-child', 'running', 'run-cycle-a');
      insertEvent(sqlite, 1, 'run-root');
      insertEvent(sqlite, 2, 'run-root');
      insertEvent(sqlite, 3, 'run-root');
      insertEvent(sqlite, 4, 'run-child');
      insertEvent(sqlite, 5, 'run-child');
      insertEvent(sqlite, 6, 'run-orphan');
      insertEvent(sqlite, 7, 'run-cycle-a');
      insertEvent(sqlite, 8, 'run-cycle-b');
      insertEvent(sqlite, 9, 'run-cycle-child');

      runOrgMigrations(sqlite, ORG_ID);
      const first = locators(sqlite);
      expect(first).toEqual([
        {
          run_id: 'run-child',
          status: 'running',
          start_thread_seq: 4,
          end_thread_seq: null,
          root_run_id: 'run-root',
        },
        {
          run_id: 'run-cycle-a',
          status: 'running',
          start_thread_seq: 7,
          end_thread_seq: null,
          root_run_id: 'run-cycle-a',
        },
        {
          run_id: 'run-cycle-b',
          status: 'running',
          start_thread_seq: 8,
          end_thread_seq: null,
          root_run_id: 'run-cycle-b',
        },
        {
          run_id: 'run-cycle-child',
          status: 'running',
          start_thread_seq: 9,
          end_thread_seq: null,
          root_run_id: 'run-cycle-a',
        },
        {
          run_id: 'run-grand',
          status: 'completed',
          start_thread_seq: 0,
          end_thread_seq: null,
          root_run_id: 'run-root',
        },
        {
          run_id: 'run-no-events',
          status: 'running',
          start_thread_seq: 0,
          end_thread_seq: null,
          root_run_id: 'run-no-events',
        },
        {
          run_id: 'run-orphan',
          status: 'failed',
          start_thread_seq: 6,
          end_thread_seq: 6,
          root_run_id: 'run-orphan',
        },
        {
          run_id: 'run-root',
          status: 'completed',
          start_thread_seq: 1,
          end_thread_seq: 3,
          root_run_id: 'run-root',
        },
      ]);

      runOrgMigrations(sqlite, ORG_ID);
      expect(locators(sqlite)).toEqual(first);
      expect(
        sqlite
          .query(
            "SELECT COUNT(*) AS count FROM org_schema_migrations WHERE version = '0056_run_thread_locators'",
          )
          .get(),
      ).toEqual({ count: 1 });
    } finally {
      sqlite.close();
    }
  });
});
