import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { ensureKnowledgeSchema } from './org-sql-knowledge.ts';
import type { ColumnInfo } from './org-sql-usage.ts';

function oldChunksTable(db: Database): void {
  db.exec(`
    CREATE TABLE knowledge_chunks (
      id TEXT PRIMARY KEY,
      source_id TEXT NOT NULL,
      uri TEXT NOT NULL,
      title TEXT,
      text TEXT NOT NULL,
      embedding BLOB,
      updated_at TEXT NOT NULL
    )
  `);
  db.exec(`
    INSERT INTO knowledge_chunks (id, source_id, uri, text, updated_at)
    VALUES ('chunk-1', 'source-1', 'file:///a.md', 'body', '2026-01-01T00:00:00.000Z')
  `);
}

function exec(db: Database): (sql: string) => void {
  return (sql) => {
    db.exec(sql);
  };
}

function all(db: Database): (sql: string) => ColumnInfo[] {
  return (sql) => db.query(sql).all() as ColumnInfo[];
}

describe('ensureKnowledgeSchema', () => {
  test('backfills org_id before creating org-scoped indexes on an existing database', () => {
    const db = new Database(':memory:');
    oldChunksTable(db);

    expect(() => ensureKnowledgeSchema(exec(db), all(db), 'org-1')).not.toThrow();

    const row = db.query('SELECT org_id FROM knowledge_chunks').get() as { org_id: string };
    expect(row.org_id).toBe('org-1');
    const indexes = db.query("PRAGMA index_list('knowledge_chunks')").all() as {
      name: string;
    }[];
    expect(indexes.some((index) => index.name === 'knowledge_chunks_org_id_uq')).toBe(true);
    const columns = all(db)('PRAGMA table_info(knowledge_chunks)');
    expect(columns.some((column) => column.name === 'embed_model')).toBe(true);
  });

  test('creates the org-scoped knowledge tables on a fresh database', () => {
    const db = new Database(':memory:');

    ensureKnowledgeSchema(exec(db), all(db), 'org-1');

    for (const table of [
      'knowledge_chunks',
      'knowledge_roots',
      'knowledge_settings',
      'knowledge_files',
      'knowledge_index_state',
    ]) {
      const columns = all(db)(`PRAGMA table_info(${table})`);
      expect(columns.some((column) => column.name === 'org_id')).toBe(true);
    }
  });
});
