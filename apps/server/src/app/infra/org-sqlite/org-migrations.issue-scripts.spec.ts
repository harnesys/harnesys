import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import {
  applyIssueScriptsMigration,
  ISSUE_SCRIPTS_MIGRATION_VERSION,
} from './org-migrations.issue-scripts.ts';
import { ORG_SQLITE_MIGRATION_VERSIONS, runOrgMigrations } from './org-migrations.ts';
import { CREATE_ISSUE_SCRIPT_RUNS_SQL } from './org-sql.ts';

const COLUMNS = [
  'id',
  'org_id',
  'board_id',
  'issue_id',
  'rule_id',
  'step',
  'command',
  'script_json',
  'phase',
  'comment',
  'verdicts_json',
  'requested_status',
  'status',
  'outcome',
  'verdict',
  'exit_code',
  'duration_ms',
  'summary',
  'diagnostics_json',
  'stdout_tail',
  'stderr_tail',
  'cwd',
  'matched_rule_id',
  'idempotency_key',
  'created_at',
  'started_at',
  'settled_at',
  'updated_at',
];

interface IndexRow {
  name: string;
  unique: number;
}

function columns(sqlite: Database, table: string): string[] {
  return (sqlite.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(
    (row) => row.name,
  );
}

function indexColumns(sqlite: Database, index: string): string[] {
  return (sqlite.query(`PRAGMA index_info(${index})`).all() as Array<{ name: string }>).map(
    (row) => row.name,
  );
}

function indexes(sqlite: Database): IndexRow[] {
  return sqlite.query(`PRAGMA index_list('issue_script_runs')`).all() as IndexRow[];
}

function tableExists(sqlite: Database, table: string): boolean {
  return (
    sqlite.query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`).get(table) !==
    null
  );
}

describe('0087_board_scripts', () => {
  test('is the last SQLite migration version', () => {
    expect(ISSUE_SCRIPTS_MIGRATION_VERSION).toBe('0087_board_scripts');
    expect(ORG_SQLITE_MIGRATION_VERSIONS.at(-1)).toBe('0087_board_scripts');
  });

  test('creates issue_script_runs with indexes on an empty database and is idempotent', () => {
    const sqlite = new Database(':memory:');
    try {
      applyIssueScriptsMigration(sqlite);
      expect(tableExists(sqlite, 'issue_script_runs')).toBe(true);
      expect(columns(sqlite, 'issue_script_runs')).toEqual(COLUMNS);

      expect(indexes(sqlite)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'issue_script_runs_issue_idx', unique: 0 }),
          expect.objectContaining({ name: 'issue_script_runs_status_idx', unique: 0 }),
          expect.objectContaining({ name: 'issue_script_runs_idempotency_key_unique', unique: 1 }),
        ]),
      );
      expect(indexColumns(sqlite, 'issue_script_runs_issue_idx')).toEqual([
        'org_id',
        'issue_id',
        'created_at',
      ]);
      expect(indexColumns(sqlite, 'issue_script_runs_status_idx')).toEqual(['org_id', 'status']);
      expect(indexColumns(sqlite, 'issue_script_runs_idempotency_key_unique')).toEqual([
        'org_id',
        'idempotency_key',
      ]);

      sqlite.run(
        `INSERT INTO issue_script_runs
          (id, org_id, board_id, issue_id, rule_id, step, command, script_json, phase, comment,
           verdicts_json, requested_status, status, outcome, verdict, exit_code, duration_ms,
           summary, diagnostics_json, stdout_tail, stderr_tail, cwd, matched_rule_id,
           idempotency_key, created_at, started_at, settled_at, updated_at)
         VALUES ('run-1', 'org-1', 'board-1', 'issue-1', NULL, 'lint', 'echo ok', '{}', 'gate',
           'always', '[]', 'todo', 'running', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
           NULL, NULL, 'key-1', '2026-01-01T00:00:00.000Z', NULL, NULL,
           '2026-01-01T00:00:00.000Z')`,
      );

      expect(() => applyIssueScriptsMigration(sqlite)).not.toThrow();
      expect(sqlite.query('SELECT id FROM issue_script_runs').all()).toEqual([{ id: 'run-1' }]);
    } finally {
      sqlite.close();
    }
  });

  test('upgrades a legacy ledger that stops at 0086', () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec(`
        CREATE TABLE org_schema_migrations (
          version TEXT PRIMARY KEY,
          applied_at TEXT NOT NULL
        )
      `);
      const insert = sqlite.prepare(
        'INSERT INTO org_schema_migrations (version, applied_at) VALUES (?, ?)',
      );
      for (const version of ORG_SQLITE_MIGRATION_VERSIONS) {
        if (version !== ISSUE_SCRIPTS_MIGRATION_VERSION) {
          insert.run(version, '2026-01-01T00:00:00.000Z');
        }
      }

      runOrgMigrations(sqlite, 'org-1');
      runOrgMigrations(sqlite, 'org-1');

      expect(tableExists(sqlite, 'issue_script_runs')).toBe(true);
      expect(columns(sqlite, 'issue_script_runs')).toEqual(COLUMNS);
      const applied = sqlite
        .query('SELECT version FROM org_schema_migrations WHERE version = ?')
        .all(ISSUE_SCRIPTS_MIGRATION_VERSION);
      expect(applied).toEqual([{ version: ISSUE_SCRIPTS_MIGRATION_VERSION }]);
    } finally {
      sqlite.close();
    }
  });

  test('fresh org DDL declares the same table and indexes', () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec(CREATE_ISSUE_SCRIPT_RUNS_SQL);
      expect(columns(sqlite, 'issue_script_runs')).toEqual(COLUMNS);
    } finally {
      sqlite.close();
    }
  });
});
