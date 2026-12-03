import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { ORG_SQLITE_MIGRATION_VERSIONS, runOrgMigrations } from './org-migrations.ts';
import { CREATE_THREAD_MESSAGE_QUEUE_SQL } from './org-sql.ts';

const ORG = 'org-queue-mentions';
const VERSION = '0050_queue_mentions';

function columns(sqlite: Database): string[] {
  return (
    sqlite.query('PRAGMA table_info(thread_message_queue)').all() as Array<{ name: string }>
  ).map((row) => row.name);
}

describe('0050_queue_mentions', () => {
  test('fresh queue DDL stores mention ids', () => {
    const sqlite = new Database(':memory:');
    sqlite.exec(CREATE_THREAD_MESSAGE_QUEUE_SQL);
    expect(columns(sqlite)).toContain('mentioned_actor_ids');
  });

  test('a legacy queue gains the column once and records the version', () => {
    const sqlite = new Database(':memory:');
    sqlite.exec(`
      CREATE TABLE thread_message_queue (
        item_id TEXT PRIMARY KEY NOT NULL,
        org_id TEXT NOT NULL DEFAULT '',
        thread_id TEXT NOT NULL,
        text TEXT,
        queued_at TEXT NOT NULL
      );
      CREATE TABLE org_schema_migrations (
        version TEXT PRIMARY KEY,
        applied_at TEXT NOT NULL
      );
    `);
    const insert = sqlite.prepare(
      'INSERT INTO org_schema_migrations (version, applied_at) VALUES (?, ?)',
    );
    for (const version of ORG_SQLITE_MIGRATION_VERSIONS.filter((entry) => entry !== VERSION)) {
      insert.run(version, '2026-01-01T00:00:00.000Z');
    }

    runOrgMigrations(sqlite, ORG);
    runOrgMigrations(sqlite, ORG);

    expect(columns(sqlite)).toContain('mentioned_actor_ids');
    expect(
      sqlite
        .query('SELECT COUNT(*) AS count FROM org_schema_migrations WHERE version = ?')
        .get(VERSION),
    ).toEqual({ count: 1 });
  });
});
