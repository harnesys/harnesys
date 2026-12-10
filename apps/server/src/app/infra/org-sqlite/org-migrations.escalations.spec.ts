import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runOrgMigrations } from './org-migrations.ts';
import { ensureOrgSchema } from './org-sql-ensure.ts';

const NOW = '2026-12-03T00:00:00.000Z';

let home = '';

function preP5Database(): string {
  home = mkdtempSync(join(tmpdir(), 'harnesys-escalations-migration-'));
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
  ('0045_assignments', '${NOW}');
CREATE TABLE actors (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  ref_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  handle TEXT,
  avatar TEXT,
  color TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  listed INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (org_id, kind, ref_id)
);
CREATE TABLE departments (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  parent_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE issue_boards (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE issues (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  board_id TEXT NOT NULL,
  status_key TEXT NOT NULL,
  assignee_actor_id TEXT,
  closed_at TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE issue_executions (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  issue_id TEXT NOT NULL,
  state TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`);
    sqlite.run(
      `INSERT INTO actors
         (id, org_id, kind, ref_id, display_name, handle, avatar, color, status, listed, created_at, updated_at)
       VALUES ('actor-user-1', 'org-1', 'user', 'user-1', 'Ada', 'ada', NULL, NULL, 'active', 1, ?, ?)`,
      [NOW, NOW],
    );
    sqlite.run(
      `INSERT INTO departments (id, org_id, name, parent_id, created_at, updated_at)
       VALUES ('unit-1', 'org-1', 'Platform', NULL, ?, ?)`,
      [NOW, NOW],
    );
  } finally {
    sqlite.close();
  }
  return path;
}

function rowsOf<T>(sqlite: Database, sql: string): T[] {
  return sqlite.query(sql).all() as T[];
}

function indexNames(sqlite: Database): string[] {
  return rowsOf<{ name: string }>(
    sqlite,
    `SELECT name FROM sqlite_master WHERE type = 'index' ORDER BY name`,
  ).map((row) => row.name);
}

afterEach(() => {
  if (home.length > 0) {
    rmSync(home, { recursive: true, force: true });
    home = '';
  }
});

describe('0046_escalations migration', () => {
  test('creates tables and indexes, enforces FKs, and is a second-run no-op', () => {
    const path = preP5Database();
    const sqlite = new Database(path);
    try {
      sqlite.exec('PRAGMA foreign_keys = ON');
      runOrgMigrations(sqlite, 'org-1');

      const indexes = indexNames(sqlite);
      expect(indexes).toEqual(
        expect.arrayContaining([
          'escalation_policies_org_event',
          'escalation_policies_dept_event',
          'escalation_events_claim',
          'escalation_events_subject_idx',
          'escalation_events_stale_idx',
          'issue_executions_issue_updated_idx',
          'issues_open_unassigned_idx',
        ]),
      );
      expect(rowsOf(sqlite, 'PRAGMA foreign_key_check')).toEqual([]);
      expect(
        rowsOf<{ version: string }>(
          sqlite,
          `SELECT version FROM org_schema_migrations WHERE version = '0046_escalations'`,
        ),
      ).toHaveLength(1);

      sqlite.run(
        `INSERT INTO escalation_policies
           (id, org_id, department_id, name, event, enabled, effective_from, created_at, updated_at)
         VALUES ('policy-1', 'org-1', NULL, 'Unassigned', 'issue.unassigned', 1, ?, ?, ?)`,
        [NOW, NOW, NOW],
      );
      sqlite.run(
        `INSERT INTO escalation_steps
           (id, org_id, policy_id, position, after_minutes, target_kind, target_id, action_kind, action_config)
         VALUES ('step-1', 'org-1', 'policy-1', 0, 60, 'subject-lead', NULL, 'notify', '{}')`,
      );
      sqlite.run(
        `INSERT INTO escalation_events
           (id, org_id, policy_id, policy_name, step_id, step_position, subject_kind, subject_id,
            anchor_at, state, attempts, action_kind, target_actor_id, claimed_at)
         VALUES ('event-1', 'org-1', 'policy-1', 'Unassigned', 'step-1', 0, 'issue', 'issue-1',
                 ?, 'done', 1, 'notify', 'actor-user-1', ?)`,
        [NOW, NOW],
      );
      sqlite.run(`DELETE FROM actors WHERE id = 'actor-user-1'`);
      expect(
        rowsOf<{ target_actor_id: string | null }>(
          sqlite,
          `SELECT target_actor_id FROM escalation_events WHERE id = 'event-1'`,
        ),
      ).toEqual([{ target_actor_id: null }]);
      sqlite.run(`DELETE FROM escalation_policies WHERE id = 'policy-1'`);
      expect(rowsOf<{ id: string }>(sqlite, 'SELECT id FROM escalation_steps')).toEqual([]);
      expect(rowsOf<{ id: string }>(sqlite, 'SELECT id FROM escalation_events')).toHaveLength(1);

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

  test('a fresh final schema runs 0046 once and stays foreign-key clean', () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-escalations-fresh-'));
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
      expect(indexNames(sqlite)).toEqual(
        expect.arrayContaining(['escalation_events_claim', 'issues_open_unassigned_idx']),
      );
      expect(
        rowsOf<{ version: string }>(
          sqlite,
          `SELECT version FROM org_schema_migrations WHERE version = '0046_escalations'`,
        ),
      ).toHaveLength(1);
      expect(rowsOf(sqlite, 'PRAGMA foreign_key_check')).toEqual([]);
    } finally {
      sqlite.close();
    }
  });
});
