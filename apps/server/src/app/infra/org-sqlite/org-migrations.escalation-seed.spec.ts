import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runOrgMigrations } from './org-migrations.ts';
import { ensureOrgSchema } from './org-sql-ensure.ts';

const NOW = '2026-12-03T00:00:00.000Z';
const VERSION = '0049_escalation_seed_state';

let home = '';

function preSeedStateDatabase(): string {
  home = mkdtempSync(join(tmpdir(), 'harnesys-escalation-seed-migration-'));
  const path = join(home, 'org.db');
  const sqlite = new Database(path, { create: true });
  try {
    sqlite.exec('PRAGMA foreign_keys = ON');
    sqlite.exec(`
CREATE TABLE org_schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
);
INSERT INTO org_schema_migrations (version, applied_at)
VALUES
  ('0042_actors', '${NOW}'),
  ('0043_structure', '${NOW}'),
  ('0044_notifications', '${NOW}'),
  ('0045_assignments', '${NOW}'),
  ('0046_escalations', '${NOW}'),
  ('0047_rule_targets', '${NOW}'),
  ('0048_threads', '${NOW}');
CREATE TABLE escalation_policies (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  department_id TEXT,
  name TEXT NOT NULL,
  event TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  effective_from TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`);
  } finally {
    sqlite.close();
  }
  return path;
}

function rowsOf<T>(sqlite: Database, sql: string): T[] {
  return sqlite.query(sql).all() as T[];
}

function columnsOf(sqlite: Database, table: string): string[] {
  return rowsOf<{ name: string }>(sqlite, `PRAGMA table_info(${table})`).map((row) => row.name);
}

afterEach(() => {
  if (home.length > 0) {
    rmSync(home, { recursive: true, force: true });
    home = '';
  }
});

describe('0049_escalation_seed_state migration', () => {
  test('creates the marker table, keeps the primary key, and is a second-run no-op', () => {
    const path = preSeedStateDatabase();
    const sqlite = new Database(path);
    try {
      sqlite.exec('PRAGMA foreign_keys = ON');
      runOrgMigrations(sqlite, 'org-1');

      expect(columnsOf(sqlite, 'escalation_seed_state')).toEqual(['org_id', 'seeded_at']);
      expect(rowsOf(sqlite, 'PRAGMA foreign_key_check')).toEqual([]);
      expect(
        rowsOf<{ version: string }>(
          sqlite,
          `SELECT version FROM org_schema_migrations WHERE version = '${VERSION}'`,
        ),
      ).toHaveLength(1);

      sqlite.run(`INSERT INTO escalation_seed_state (org_id, seeded_at) VALUES ('org-1', ?)`, [
        NOW,
      ]);
      expect(() =>
        sqlite.run(`INSERT INTO escalation_seed_state (org_id, seeded_at) VALUES ('org-1', ?)`, [
          NOW,
        ]),
      ).toThrow();
      expect(
        rowsOf<{ org_id: string; seeded_at: string }>(
          sqlite,
          'SELECT * FROM escalation_seed_state',
        ),
      ).toEqual([{ org_id: 'org-1', seeded_at: NOW }]);

      const snapshot = rowsOf<{ version: string; applied_at: string }>(
        sqlite,
        'SELECT version, applied_at FROM org_schema_migrations ORDER BY version',
      );
      runOrgMigrations(sqlite, 'org-1');
      expect(
        rowsOf<{ version: string; applied_at: string }>(
          sqlite,
          'SELECT version, applied_at FROM org_schema_migrations ORDER BY version',
        ),
      ).toEqual(snapshot);
      expect(rowsOf(sqlite, 'PRAGMA foreign_key_check')).toEqual([]);
    } finally {
      sqlite.close();
    }
  });

  test('a fresh final schema runs 0049 once and stays foreign-key clean', () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-escalation-seed-fresh-'));
    const path = join(home, 'org.db');
    const sqlite = new Database(path, { create: true });
    try {
      sqlite.exec('PRAGMA foreign_keys = ON');
      ensureOrgSchema(
        (sql) => sqlite.exec(sql),
        (sql) => sqlite.query(sql).all() as { name: string }[],
        'org-1',
      );
      runOrgMigrations(sqlite, 'org-1');
      expect(columnsOf(sqlite, 'escalation_seed_state')).toEqual(['org_id', 'seeded_at']);
      expect(
        rowsOf<{ version: string }>(
          sqlite,
          `SELECT version FROM org_schema_migrations WHERE version = '${VERSION}'`,
        ),
      ).toHaveLength(1);
      expect(rowsOf(sqlite, 'PRAGMA foreign_key_check')).toEqual([]);
    } finally {
      sqlite.close();
    }
  });
});
