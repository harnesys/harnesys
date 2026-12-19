import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { ARCHIVE_MIGRATION_VERSION, applyArchiveMigration } from './org-migrations.archive.ts';

function columns(sqlite: Database, table: string): string[] {
  return (sqlite.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(
    (row) => row.name,
  );
}

describe('0089_archive', () => {
  test('is the last SQLite migration version', () => {
    expect(ARCHIVE_MIGRATION_VERSION).toBe('0089_archive');
  });

  test('adds archived_at to threads and eval_benches idempotently', () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec(`
        CREATE TABLE threads (id TEXT PRIMARY KEY, org_id TEXT NOT NULL);
        CREATE TABLE eval_benches (org_id TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (org_id, id));
        INSERT INTO threads (id, org_id) VALUES ('thread-1', 'org-1');
        INSERT INTO eval_benches (org_id, id) VALUES ('org-1', 'bench-1');
      `);
      applyArchiveMigration(sqlite);
      applyArchiveMigration(sqlite);

      expect(columns(sqlite, 'threads')).toEqual(['id', 'org_id', 'archived_at']);
      expect(columns(sqlite, 'eval_benches')).toEqual(['org_id', 'id', 'archived_at']);
      expect(sqlite.query('SELECT id, archived_at FROM threads').all()).toEqual([
        { id: 'thread-1', archived_at: null },
      ]);
      expect(sqlite.query('SELECT id, archived_at FROM eval_benches').all()).toEqual([
        { id: 'bench-1', archived_at: null },
      ]);
    } finally {
      sqlite.close();
    }
  });

  test('is a no-op when the tables are absent', () => {
    const sqlite = new Database(':memory:');
    try {
      expect(() => applyArchiveMigration(sqlite)).not.toThrow();
    } finally {
      sqlite.close();
    }
  });
});
