import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import {
  applySidebarArchiveMigration,
  SIDEBAR_ARCHIVE_MIGRATION_VERSION,
} from './org-migrations.sidebar-archive.ts';
import { ORG_SQLITE_MIGRATION_VERSIONS } from './org-migrations.ts';

interface ColumnInfo {
  name: string;
}

function columns(sqlite: Database, table: string): string[] {
  return (sqlite.query(`PRAGMA table_info(${table})`).all() as ColumnInfo[]).map(
    (column) => column.name,
  );
}

describe('0093_sidebar_archive', () => {
  test('is registered in the SQLite migration chain', () => {
    expect(SIDEBAR_ARCHIVE_MIGRATION_VERSION).toBe('0093_sidebar_archive');
    expect(ORG_SQLITE_MIGRATION_VERSIONS.at(-1)).toBe('0097_memory_triage_rubric_reset');
  });

  test('adds archived_at to sidebar entity tables idempotently', () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec(`
        CREATE TABLE dashboards (org_id TEXT, id TEXT, name TEXT);
        CREATE TABLE workflow_definitions (id TEXT PRIMARY KEY, status TEXT);
        CREATE TABLE workflow_runs (id TEXT PRIMARY KEY, status TEXT);
        CREATE TABLE notifications (id TEXT PRIMARY KEY, title TEXT);
        CREATE TABLE approvals (id TEXT PRIMARY KEY, status TEXT);
      `);
      applySidebarArchiveMigration(sqlite);
      applySidebarArchiveMigration(sqlite);

      for (const table of [
        'dashboards',
        'workflow_definitions',
        'workflow_runs',
        'notifications',
        'approvals',
      ]) {
        expect(columns(sqlite, table), table).toContain('archived_at');
      }
    } finally {
      sqlite.close();
    }
  });

  test('is a no-op when sidebar tables are absent', () => {
    const sqlite = new Database(':memory:');
    try {
      expect(() => applySidebarArchiveMigration(sqlite)).not.toThrow();
    } finally {
      sqlite.close();
    }
  });
});
