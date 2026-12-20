import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import {
  applyIssueScriptsMigration,
  ISSUE_SCRIPTS_MIGRATION_VERSION,
} from './org-migrations.issue-scripts.ts';
import {
  applyIssueScriptsSettlementMigration,
  ISSUE_SCRIPTS_SETTLEMENT_MIGRATION_VERSION,
  migrateExistingIssueScriptRuns,
} from './org-migrations.issue-scripts-settlement.ts';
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
  'handled_at',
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
  test('is followed by the settlement migration as the last SQLite version', () => {
    expect(ISSUE_SCRIPTS_MIGRATION_VERSION).toBe('0087_board_scripts');
    expect(ISSUE_SCRIPTS_SETTLEMENT_MIGRATION_VERSION).toBe('0088_board_scripts_settlement');
    expect(ORG_SQLITE_MIGRATION_VERSIONS.at(-1)).toBe('0092_workflow_steps_pending_idempotency');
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
          expect.objectContaining({ name: 'issue_script_runs_active_step_unique', unique: 1 }),
          expect.objectContaining({ name: 'issue_script_runs_unhandled_idx', unique: 0 }),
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
        if (version < ISSUE_SCRIPTS_MIGRATION_VERSION) {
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
      expect(columns(sqlite, 'issue_script_runs')).toEqual(COLUMNS);
    } finally {
      sqlite.close();
    }
  });

  test('0088 adds handled_at, backfills settled rows and enforces one active step per card', () => {
    const sqlite = new Database(':memory:');
    try {
      applyIssueScriptsMigration(sqlite);
      sqlite.run(
        `INSERT INTO issue_script_runs
          (id, org_id, board_id, issue_id, rule_id, step, command, script_json, phase, comment,
           verdicts_json, requested_status, status, outcome, matched_rule_id, idempotency_key,
           created_at, started_at, settled_at, updated_at)
         VALUES ('old-settled', 'org-1', 'board-1', 'issue-1', NULL, 'lint', 'true', '{}',
           'gate', 'always', '[]', 'todo', 'completed', 'completed', NULL, 'k1',
           '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z',
           '2026-01-01T00:00:01.000Z', '2026-01-01T00:00:01.000Z')`,
      );
      sqlite.run(
        `INSERT INTO issue_script_runs
          (id, org_id, board_id, issue_id, rule_id, step, command, script_json, phase, comment,
           verdicts_json, requested_status, status, matched_rule_id, idempotency_key,
           created_at, started_at, updated_at)
         VALUES ('old-running', 'org-1', 'board-1', 'issue-1', NULL, 'lint', 'true', '{}',
           'gate', 'always', '[]', 'todo', 'running', NULL, 'k2',
           '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z',
           '2026-01-01T00:00:00.000Z')`,
      );
      applyIssueScriptsSettlementMigration(sqlite);
      expect(
        sqlite.query('SELECT id, handled_at FROM issue_script_runs ORDER BY id').all(),
      ).toEqual([
        { id: 'old-running', handled_at: null },
        { id: 'old-settled', handled_at: '2026-01-01T00:00:01.000Z' },
      ]);
      expect(() =>
        sqlite.run(
          `INSERT INTO issue_script_runs
            (id, org_id, board_id, issue_id, step, command, script_json, phase, comment,
             verdicts_json, requested_status, status, idempotency_key, created_at, updated_at)
           VALUES ('duplicate', 'org-1', 'board-1', 'issue-1', 'lint', 'true', '{}', 'gate',
             'always', '[]', 'todo', 'running', 'k3', '2026-01-01T00:00:02.000Z',
             '2026-01-01T00:00:02.000Z')`,
        ),
      ).toThrow();
    } finally {
      sqlite.close();
    }
  });

  test('the open path upgrades an existing 0087 table before fresh DDL runs', () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec(`
        CREATE TABLE issue_script_runs (
          id TEXT PRIMARY KEY NOT NULL,
          org_id TEXT NOT NULL,
          board_id TEXT NOT NULL,
          issue_id TEXT NOT NULL,
          rule_id TEXT,
          step TEXT NOT NULL,
          command TEXT NOT NULL,
          script_json TEXT NOT NULL,
          phase TEXT NOT NULL,
          comment TEXT NOT NULL,
          verdicts_json TEXT NOT NULL DEFAULT '[]',
          requested_status TEXT NOT NULL,
          status TEXT NOT NULL,
          outcome TEXT,
          verdict TEXT,
          exit_code INTEGER,
          duration_ms INTEGER,
          summary TEXT,
          diagnostics_json TEXT,
          stdout_tail TEXT,
          stderr_tail TEXT,
          cwd TEXT,
          matched_rule_id TEXT,
          idempotency_key TEXT NOT NULL,
          created_at TEXT NOT NULL,
          started_at TEXT,
          settled_at TEXT,
          updated_at TEXT NOT NULL
        );
        INSERT INTO issue_script_runs
          (id, org_id, board_id, issue_id, step, command, script_json, phase, comment,
           verdicts_json, requested_status, status, outcome, idempotency_key,
           created_at, settled_at, updated_at)
        VALUES
          ('run-1', 'org-1', 'board-1', 'issue-1', 'lint', 'true', '{}', 'gate', 'always',
           '[]', 'todo', 'completed', 'completed', 'k1',
           '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:01.000Z', '2026-01-01T00:00:01.000Z'),
          ('run-2', 'org-1', 'board-1', 'issue-1', 'lint', 'true', '{}', 'gate', 'always',
           '[]', 'todo', 'running', NULL, 'k2',
           '2026-01-01T00:00:02.000Z', NULL, '2026-01-01T00:00:02.000Z');
      `);
      const exec = (sql: string): void => {
        sqlite.exec(sql);
      };
      const all = (sql: string): Array<{ name: string }> =>
        sqlite.query(sql).all() as Array<{ name: string }>;
      migrateExistingIssueScriptRuns(exec, all);
      expect(columns(sqlite, 'issue_script_runs')).toContain('handled_at');
      expect(indexes(sqlite).map((row) => row.name)).toEqual(
        expect.arrayContaining([
          'issue_script_runs_active_step_unique',
          'issue_script_runs_unhandled_idx',
        ]),
      );
      expect(
        sqlite.query("SELECT id, handled_at FROM issue_script_runs WHERE id = 'run-1'").get(),
      ).toEqual({ id: 'run-1', handled_at: '2026-01-01T00:00:01.000Z' });
      expect(() => sqlite.exec(CREATE_ISSUE_SCRIPT_RUNS_SQL)).not.toThrow();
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
