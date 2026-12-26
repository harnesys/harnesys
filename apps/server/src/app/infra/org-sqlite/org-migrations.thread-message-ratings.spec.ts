import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { ORG_SCHEMA_MIGRATIONS } from '../persistence/postgres/postgres-migrations.ts';
import * as threadMessageRatings from './org-migrations.thread-message-ratings.ts';
import { ORG_SQLITE_MIGRATION_VERSIONS } from './org-migrations.ts';

describe('0100_thread_message_ratings', () => {
  test('is the last SQLite migration and exists in Postgres', () => {
    expect(threadMessageRatings.THREAD_MESSAGE_RATINGS_VERSION).toBe('0100_thread_message_ratings');
    expect(ORG_SQLITE_MIGRATION_VERSIONS.at(-1)).toBe('0100_thread_message_ratings');
    expect(ORG_SCHEMA_MIGRATIONS.map((migration) => migration.version)).toContain(
      '0100_thread_message_ratings',
    );
  });

  test('creates thread_message_ratings idempotently with a 0/1 value constraint', () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec(`
CREATE TABLE actors (id TEXT PRIMARY KEY);
CREATE TABLE threads (id TEXT PRIMARY KEY);
CREATE TABLE run_events (
  thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  thread_seq INTEGER NOT NULL,
  PRIMARY KEY (thread_id, thread_seq)
);
`);
      threadMessageRatings.applyThreadMessageRatingsMigration(sqlite);
      threadMessageRatings.applyThreadMessageRatingsMigration(sqlite);
      const columns = sqlite.query('PRAGMA table_info(thread_message_ratings)').all() as Array<{
        name: string;
        type: string;
        notnull: number;
        pk: number;
      }>;
      expect(columns.map((column) => column.name)).toEqual([
        'org_id',
        'thread_id',
        'thread_seq',
        'actor_id',
        'value',
        'created_at',
        'updated_at',
      ]);
      expect(columns.filter((column) => column.pk > 0).map((column) => column.name)).toEqual([
        'org_id',
        'thread_id',
        'thread_seq',
        'actor_id',
      ]);
      sqlite.run(`INSERT INTO actors (id) VALUES ('actor-1')`);
      sqlite.run(`INSERT INTO threads (id) VALUES ('thread-1')`);
      sqlite.run(`INSERT INTO run_events (thread_id, thread_seq) VALUES ('thread-1', 1)`);
      sqlite.run(`INSERT INTO run_events (thread_id, thread_seq) VALUES ('thread-1', 2)`);
      sqlite.run(`INSERT INTO run_events (thread_id, thread_seq) VALUES ('thread-1', 3)`);
      const insert = sqlite.prepare(
        `INSERT INTO thread_message_ratings
          (org_id, thread_id, thread_seq, actor_id, value, created_at, updated_at)
         VALUES ('org-1', 'thread-1', ?, 'actor-1', ?, '2026-01-01', '2026-01-01')`,
      );
      insert.run(1, 1);
      insert.run(2, 0);
      expect(() => insert.run(3, 2)).toThrow();
    } finally {
      sqlite.close();
    }
  });
});
