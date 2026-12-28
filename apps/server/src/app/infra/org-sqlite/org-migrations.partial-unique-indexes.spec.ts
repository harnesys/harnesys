import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { ORG_SCHEMA_MIGRATIONS } from '../persistence/postgres/postgres-migrations.ts';
import {
  applyPartialUniqueIndexesMigration,
  PARTIAL_UNIQUE_INDEXES_MIGRATION_VERSION,
} from './org-migrations.partial-unique-indexes.ts';
import { ORG_SQLITE_MIGRATION_VERSIONS } from './org-migrations.ts';
import { ensureOrgSchema } from './org-sql-ensure.ts';

function legacyHostJobsTable(db: Database): void {
  db.exec(`
    CREATE TABLE host_jobs (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      host_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      state TEXT NOT NULL,
      steps_json TEXT NOT NULL DEFAULT '[]',
      log_text TEXT NOT NULL DEFAULT '',
      seq INTEGER NOT NULL DEFAULT 0,
      error TEXT,
      started_at TEXT NOT NULL,
      finished_at TEXT
    )
  `);
}

function legacyQueueTable(db: Database): void {
  db.exec(`
    CREATE TABLE thread_message_queue (
      item_id TEXT PRIMARY KEY NOT NULL,
      org_id TEXT NOT NULL DEFAULT '',
      thread_id TEXT NOT NULL,
      thread_seq INTEGER,
      target_agent_id TEXT,
      text TEXT,
      attachments TEXT,
      origin TEXT,
      client_event_id TEXT,
      mode TEXT,
      quote TEXT,
      mentioned_actor_ids TEXT,
      target_run_id TEXT,
      queued_at TEXT NOT NULL,
      delivered_at TEXT
    )
  `);
}

describe('0102_partial_unique_indexes', () => {
  test('is registered in both SQLite and Postgres migration chains', () => {
    expect(PARTIAL_UNIQUE_INDEXES_MIGRATION_VERSION).toBe('0102_partial_unique_indexes');
    expect(ORG_SQLITE_MIGRATION_VERSIONS.at(-1)).toBe('0102_partial_unique_indexes');
    expect(ORG_SCHEMA_MIGRATIONS.map((migration) => migration.version)).toContain(
      '0102_partial_unique_indexes',
    );
  });

  test('deduplicates pre-existing running host_jobs and enforces host_jobs_org_host_running', () => {
    const db = new Database(':memory:');
    try {
      legacyHostJobsTable(db);
      db.run(
        `INSERT INTO host_jobs (id, org_id, host_id, kind, state, started_at)
         VALUES ('job-old', 'org-1', 'host-1', 'provision', 'running', '2026-01-01T00:00:00Z')`,
      );
      db.run(
        `INSERT INTO host_jobs (id, org_id, host_id, kind, state, started_at)
         VALUES ('job-new', 'org-1', 'host-1', 'provision', 'running', '2026-01-02T00:00:00Z')`,
      );
      db.run(
        `INSERT INTO host_jobs (id, org_id, host_id, kind, state, started_at, finished_at)
         VALUES ('job-done', 'org-1', 'host-1', 'provision', 'done', '2026-01-01T00:00:00Z', '2026-01-01T00:01:00Z')`,
      );

      applyPartialUniqueIndexesMigration(db);
      applyPartialUniqueIndexesMigration(db);

      const rows = db.query('SELECT id, state, error FROM host_jobs ORDER BY id').all() as Array<{
        id: string;
        state: string;
        error: string | null;
      }>;
      expect(rows).toEqual([
        { id: 'job-done', state: 'done', error: null },
        { id: 'job-new', state: 'running', error: null },
        {
          id: 'job-old',
          state: 'failed',
          error: 'superseded duplicate running host job',
        },
      ]);

      expect(() =>
        db.run(
          `INSERT INTO host_jobs (id, org_id, host_id, kind, state, started_at)
           VALUES ('job-conflict', 'org-1', 'host-1', 'provision', 'running', '2026-01-03T00:00:00Z')`,
        ),
      ).toThrow(/UNIQUE constraint failed/);

      // Multiple failed/done rows for the same host remain allowed
      expect(() =>
        db.run(
          `INSERT INTO host_jobs (id, org_id, host_id, kind, state, started_at)
           VALUES ('job-failed-2', 'org-1', 'host-1', 'provision', 'failed', '2026-01-03T00:00:00Z')`,
        ),
      ).not.toThrow();
    } finally {
      db.close();
    }
  });

  test('deduplicates pre-existing thread_message_queue client_event_id rows without deleting messages', () => {
    const db = new Database(':memory:');
    try {
      legacyQueueTable(db);
      db.run(
        `INSERT INTO thread_message_queue (item_id, org_id, thread_id, client_event_id, queued_at, delivered_at)
         VALUES ('item-1', 'org-1', 'thread-1', 'evt-1', '2026-01-01T00:00:00Z', NULL)`,
      );
      db.run(
        `INSERT INTO thread_message_queue (item_id, org_id, thread_id, client_event_id, queued_at, delivered_at)
         VALUES ('item-2', 'org-1', 'thread-1', 'evt-1', '2026-01-02T00:00:00Z', '2026-01-02T00:01:00Z')`,
      );
      db.run(
        `INSERT INTO thread_message_queue (item_id, org_id, thread_id, client_event_id, queued_at, delivered_at)
         VALUES ('item-null-1', 'org-1', 'thread-1', NULL, '2026-01-03T00:00:00Z', NULL)`,
      );

      applyPartialUniqueIndexesMigration(db);
      applyPartialUniqueIndexesMigration(db);

      const rows = db
        .query('SELECT item_id, client_event_id FROM thread_message_queue ORDER BY item_id')
        .all() as Array<{ item_id: string; client_event_id: string | null }>;
      // Delivered row wins; duplicate has client_event_id cleared with zero rows lost
      expect(rows).toEqual([
        { item_id: 'item-1', client_event_id: null },
        { item_id: 'item-2', client_event_id: 'evt-1' },
        { item_id: 'item-null-1', client_event_id: null },
      ]);

      expect(() =>
        db.run(
          `INSERT INTO thread_message_queue (item_id, org_id, thread_id, client_event_id, queued_at)
           VALUES ('item-conflict', 'org-1', 'thread-1', 'evt-1', '2026-01-04T00:00:00Z')`,
        ),
      ).toThrow(/UNIQUE constraint failed/);

      // Multiple NULL client_event_id rows remain allowed
      expect(() =>
        db.run(
          `INSERT INTO thread_message_queue (item_id, org_id, thread_id, client_event_id, queued_at)
           VALUES ('item-null-2', 'org-1', 'thread-1', NULL, '2026-01-04T00:00:00Z')`,
        ),
      ).not.toThrow();
    } finally {
      db.close();
    }
  });

  test('ensureOrgSchema safely upgrades legacy databases containing duplicate rows', () => {
    const db = new Database(':memory:');
    try {
      legacyHostJobsTable(db);
      db.run(
        `INSERT INTO host_jobs (id, org_id, host_id, kind, state, started_at)
         VALUES ('j1', 'org-1', 'host-1', 'provision', 'running', '2026-01-01T00:00:00Z'),
                ('j2', 'org-1', 'host-1', 'provision', 'running', '2026-01-02T00:00:00Z')`,
      );
      expect(() =>
        ensureOrgSchema(
          (statement) => db.exec(statement),
          (statement) => db.query(statement).all() as Array<{ name: string }>,
          'org-1',
        ),
      ).not.toThrow();

      const index = db
        .query(
          "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'host_jobs_org_host_running'",
        )
        .get();
      expect(index).toEqual({ name: 'host_jobs_org_host_running' });
    } finally {
      db.close();
    }
  });
});
