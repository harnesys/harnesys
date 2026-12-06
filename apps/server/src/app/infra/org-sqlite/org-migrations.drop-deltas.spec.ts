import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { runOrgMigrations } from './org-migrations.ts';
import { ensureOrgSchema } from './org-sql-ensure.ts';

const ORG_ID = 'org-drop-deltas';
const THREAD_ID = 'thread-drop-deltas';
const RUN_ID = 'run-drop-deltas';
const AT = '2026-12-06T00:00:00.000Z';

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
  sqlite
    .prepare(
      `INSERT INTO runs (
         run_id, org_id, thread_id, agent_name, status, created_at, updated_at
       ) VALUES (?, ?, ?, 'agent', 'completed', ?, ?)`,
    )
    .run(RUN_ID, ORG_ID, THREAD_ID, AT, AT);
  return sqlite;
}

function insertEvent(
  sqlite: Database,
  threadSeq: number,
  type: string,
  metadata: Record<string, unknown>,
): void {
  sqlite
    .prepare(
      `INSERT INTO run_events (
         org_id, thread_id, thread_seq, run_id, seq, type, timestamp, metadata, conversational
       ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, 0)`,
    )
    .run(ORG_ID, THREAD_ID, threadSeq, RUN_ID, threadSeq, type, JSON.stringify(metadata));
}

function insertQueuedUser(sqlite: Database): void {
  sqlite
    .prepare(
      `INSERT INTO thread_message_queue (
         item_id, org_id, thread_id, text, queued_at
       ) VALUES ('queue-1', ?, ?, 'queued user', ?)`,
    )
    .run(ORG_ID, THREAD_ID, AT);
}

function types(sqlite: Database): string[] {
  return (
    sqlite
      .query('SELECT type FROM run_events WHERE thread_id = ? ORDER BY thread_seq')
      .all(THREAD_ID) as Array<{ type: string }>
  ).map((row) => row.type);
}

describe('0057_drop_delta_events', () => {
  test('deletes delta rows, keeps block rows and queued users, and is idempotent', () => {
    const sqlite = openSchema();
    try {
      insertEvent(sqlite, 1, 'user', { text: 'hello' });
      insertEvent(sqlite, 2, 'text-delta', { text: 'partial answer' });
      insertEvent(sqlite, 3, 'model.usage', {
        usage: { model: 'm', promptTokens: 1, generatedTokens: 1 },
        text: 'final answer',
      });
      insertEvent(sqlite, 4, 'reasoning-delta', { text: 'partial thinking' });
      insertEvent(sqlite, 5, 'tool', {
        phase: 'completed',
        toolCallId: 'call-1',
        name: 'shell',
      });
      insertQueuedUser(sqlite);

      runOrgMigrations(sqlite, ORG_ID);
      expect(types(sqlite)).toEqual(['user', 'model.usage', 'tool']);
      expect(sqlite.query('SELECT COUNT(*) AS count FROM thread_message_queue').get()).toEqual({
        count: 1,
      });
      expect(
        sqlite
          .query('SELECT COUNT(*) AS count FROM org_schema_migrations WHERE version = ?')
          .get('0057_drop_delta_events'),
      ).toEqual({ count: 1 });

      runOrgMigrations(sqlite, ORG_ID);
      expect(types(sqlite)).toEqual(['user', 'model.usage', 'tool']);
    } finally {
      sqlite.close();
    }
  });
});
