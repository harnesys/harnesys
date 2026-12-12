import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  applyIssueHierarchyTypesMigration,
  ISSUE_HIERARCHY_TYPES_MIGRATION_VERSION,
  prepareIssueHierarchyTypesMigration,
} from './org-migrations.issue-hierarchy-types.ts';
import { ORG_SQLITE_MIGRATION_VERSIONS, runOrgMigrations } from './org-migrations.ts';

const LEGACY_TIME = '2026-01-01T00:00:00.000Z';

const LEGACY_SCHEMA_SQL = `
CREATE TABLE org_schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
);
CREATE TABLE actors (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL
);
CREATE TABLE issue_boards (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '#6366f1',
  icon TEXT NOT NULL DEFAULT 'kanban-square',
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'archived')),
  archived_at TEXT,
  department_id TEXT,
  max_runs_per_status INTEGER NOT NULL DEFAULT 10,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE issues (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  board_id TEXT NOT NULL REFERENCES issue_boards(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status_key TEXT NOT NULL,
  priority INTEGER NOT NULL DEFAULT 3 CHECK(priority BETWEEN 1 AND 4),
  type TEXT NOT NULL DEFAULT 'task'
    CHECK(type IN ('task', 'bug', 'research', 'feature', 'improvement', 'review')),
  assignee_actor_id TEXT,
  assigned_by_actor_id TEXT,
  assigned_at TEXT,
  created_by_actor_id TEXT,
  labels TEXT NOT NULL DEFAULT '[]',
  parent_issue_id TEXT REFERENCES issues(id) ON DELETE CASCADE,
  start_date TEXT,
  due_date TEXT,
  closed_at TEXT,
  fire_trail TEXT NOT NULL DEFAULT '[]',
  blocked_reason TEXT,
  retry_at TEXT,
  source_id TEXT,
  workspace_subpath TEXT,
  worktree_base_branch TEXT,
  branch TEXT,
  worktree_on_status TEXT,
  archived_at TEXT,
  status_entered_at TEXT,
  client_key TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE issue_comments (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX issues_org_idx ON issues(org_id, status_key);
CREATE INDEX issues_board_idx ON issues(org_id, board_id, status_key);
CREATE INDEX issues_parent_idx ON issues(org_id, parent_issue_id);
CREATE INDEX issues_assignee_actor_idx ON issues(org_id, assignee_actor_id);
CREATE INDEX issues_open_unassigned_idx
  ON issues(org_id, updated_at)
  WHERE assignee_actor_id IS NULL AND closed_at IS NULL AND archived_at IS NULL;
CREATE UNIQUE INDEX issues_board_client_key_unique
  ON issues(org_id, board_id, client_key);
`;

const ISSUE_INDEX_NAMES = [
  'issues_assignee_actor_idx',
  'issues_board_client_key_unique',
  'issues_board_idx',
  'issues_open_unassigned_idx',
  'issues_org_idx',
  'issues_parent_idx',
];

interface IssueRow {
  id: string;
  parent_issue_id: string | null;
  type: string;
  labels: string;
  start_date: string | null;
  status_entered_at: string | null;
  client_key: string | null;
}

let home = '';

function legacyDatabase(): string {
  home = mkdtempSync(join(tmpdir(), 'harnesys-issue-hierarchy-migration-'));
  const path = join(home, 'org.db');
  const sqlite = new Database(path, { create: true });
  try {
    sqlite.exec('PRAGMA foreign_keys = ON');
    sqlite.exec(LEGACY_SCHEMA_SQL);
    for (const version of ORG_SQLITE_MIGRATION_VERSIONS) {
      if (version >= ISSUE_HIERARCHY_TYPES_MIGRATION_VERSION) {
        continue;
      }
      sqlite.run('INSERT INTO org_schema_migrations (version, applied_at) VALUES (?, ?)', [
        version,
        LEGACY_TIME,
      ]);
    }
    sqlite.run(
      `INSERT INTO issue_boards (id, org_id, name, created_at, updated_at)
       VALUES ('board-1', 'org-1', 'Board', ?, ?)`,
      [LEGACY_TIME, LEGACY_TIME],
    );
    sqlite.run(
      `INSERT INTO issues
         (id, org_id, board_id, title, status_key, type, labels, start_date,
          status_entered_at, client_key, created_at, updated_at)
       VALUES ('issue-parent', 'org-1', 'board-1', 'Parent', 'todo', 'task', '["urgent"]', ?, ?, 'parent-key', ?, ?)`,
      ['2026-02-01', LEGACY_TIME, LEGACY_TIME, LEGACY_TIME],
    );
    sqlite.run(
      `INSERT INTO issues
         (id, org_id, board_id, title, status_key, type, labels, parent_issue_id,
          due_date, status_entered_at, created_at, updated_at)
       VALUES ('issue-child', 'org-1', 'board-1', 'Child', 'todo', 'bug', '["hierarchy"]', 'issue-parent', ?, ?, ?, ?)`,
      ['2026-03-01', LEGACY_TIME, LEGACY_TIME, LEGACY_TIME],
    );
    sqlite.run(
      `INSERT INTO issue_comments (id, org_id, issue_id, body, created_at)
       VALUES ('comment-1', 'org-1', 'issue-parent', 'First note', ?)`,
      [LEGACY_TIME],
    );
  } finally {
    sqlite.close();
  }
  return path;
}

function backups(): string[] {
  return readdirSync(home)
    .filter((name) => name.startsWith('org.db.bak-'))
    .sort();
}

function openBackup(name: string | undefined): Database {
  if (name === undefined) {
    throw new Error('expected a backup of the org database');
  }
  return new Database(join(home, name), { readonly: true });
}

function rowCount(sqlite: Database, table: string): number {
  const row = sqlite.query(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number };
  return row.count;
}

function issueRows(sqlite: Database): IssueRow[] {
  return sqlite.query('SELECT * FROM issues ORDER BY id').all() as IssueRow[];
}

function commentIds(sqlite: Database): string[] {
  const rows = sqlite.query('SELECT id FROM issue_comments ORDER BY id').all() as Array<{
    id: string;
  }>;
  return rows.map((row) => row.id);
}

function columnNames(sqlite: Database, table: string): string[] {
  const rows = sqlite.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return rows.map((row) => row.name);
}

function tableSql(sqlite: Database): string {
  const row = sqlite
    .query(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'issues'`)
    .get() as { sql: string };
  return row.sql;
}

function indexNames(sqlite: Database): string[] {
  const rows = sqlite
    .query(
      `SELECT name FROM sqlite_master
       WHERE type = 'index' AND tbl_name = 'issues' AND name NOT LIKE 'sqlite_%'
       ORDER BY name`,
    )
    .all() as Array<{ name: string }>;
  return rows.map((row) => row.name);
}

function insertIssue(sqlite: Database, id: string, type: string): void {
  sqlite.run(
    `INSERT INTO issues (id, org_id, board_id, title, status_key, type, created_at, updated_at)
     VALUES (?, 'org-1', 'board-1', ?, 'todo', ?, ?, ?)`,
    [id, id, type, LEGACY_TIME, LEGACY_TIME],
  );
}

afterEach(() => {
  if (home.length > 0) {
    rmSync(home, { recursive: true, force: true });
    home = '';
  }
});

describe('0072_issue_hierarchy_types', () => {
  test('rebuilds legacy issues with hierarchy types, preserves rows and indexes, and is idempotent', () => {
    const path = legacyDatabase();
    const sqlite = new Database(path);
    try {
      sqlite.exec('PRAGMA foreign_keys = ON');
      const rowsBefore = issueRows(sqlite);
      const columnsBefore = columnNames(sqlite, 'issues');
      expect(rowsBefore).toHaveLength(2);
      expect(commentIds(sqlite)).toEqual(['comment-1']);

      runOrgMigrations(sqlite, 'org-1');

      const backupsAfterRun = backups();
      expect(backupsAfterRun).toHaveLength(1);
      const backup = openBackup(backupsAfterRun[0]);
      try {
        expect(rowCount(backup, 'issues')).toBe(2);
        expect(rowCount(backup, 'issue_comments')).toBe(1);
      } finally {
        backup.close();
      }
      expect(commentIds(sqlite)).toEqual(['comment-1']);
      expect(issueRows(sqlite)).toEqual(rowsBefore);
      expect(columnNames(sqlite, 'issues')).toEqual(columnsBefore);
      expect(issueRows(sqlite).find((row) => row.id === 'issue-parent')).toMatchObject({
        labels: '["urgent"]',
        start_date: '2026-02-01',
        status_entered_at: LEGACY_TIME,
        client_key: 'parent-key',
      });
      expect(issueRows(sqlite).find((row) => row.id === 'issue-child')).toMatchObject({
        parent_issue_id: 'issue-parent',
      });

      const sql = tableSql(sqlite);
      expect(sql).toContain("'initiative'");
      expect(sql).toContain("'epic'");
      expect(sql).toContain("'story'");
      expect(sql).toContain("'review'");
      expect(indexNames(sqlite)).toEqual(ISSUE_INDEX_NAMES);
      expect(sqlite.query('PRAGMA foreign_key_check').all()).toEqual([]);

      insertIssue(sqlite, 'issue-epic', 'epic');
      insertIssue(sqlite, 'issue-story', 'story');
      expect(issueRows(sqlite)).toHaveLength(4);
      expect(() => insertIssue(sqlite, 'issue-invalid', 'saga')).toThrow(/CHECK constraint failed/);

      sqlite.run(
        `INSERT INTO issue_comments (id, org_id, issue_id, body, created_at)
                  VALUES ('comment-2', 'org-1', 'issue-epic', 'Note', ?)`,
        [LEGACY_TIME],
      );
      expect(() =>
        sqlite.run(
          `INSERT INTO issue_comments (id, org_id, issue_id, body, created_at)
           VALUES ('comment-orphan', 'org-1', 'missing-issue', 'Orphan', ?)`,
          [LEGACY_TIME],
        ),
      ).toThrow(/FOREIGN KEY constraint failed/);
      sqlite.run(`DELETE FROM issues WHERE id = 'issue-parent'`);
      expect(commentIds(sqlite)).toEqual(['comment-2']);

      const sqlAfterFirstRun = tableSql(sqlite);
      const rowsAfterFirstRun = issueRows(sqlite);
      applyIssueHierarchyTypesMigration(sqlite);
      expect(tableSql(sqlite)).toBe(sqlAfterFirstRun);
      expect(issueRows(sqlite)).toEqual(rowsAfterFirstRun);
      expect(indexNames(sqlite)).toEqual(ISSUE_INDEX_NAMES);
      expect(backups()).toEqual(backupsAfterRun);
    } finally {
      sqlite.close();
    }
  });

  test('is a no-op without an issues table', () => {
    const sqlite = new Database(':memory:');
    try {
      expect(() => applyIssueHierarchyTypesMigration(sqlite)).not.toThrow();
      expect(() => prepareIssueHierarchyTypesMigration(sqlite, 'org-1')).not.toThrow();
    } finally {
      sqlite.close();
    }
  });

  test('keeps the registered version', () => {
    expect(ISSUE_HIERARCHY_TYPES_MIGRATION_VERSION).toBe('0072_issue_hierarchy_types');
  });
});
