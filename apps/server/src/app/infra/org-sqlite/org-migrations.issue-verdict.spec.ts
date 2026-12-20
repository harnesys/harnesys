import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import {
  applyIssueVerdictMigration,
  ISSUE_VERDICT_MIGRATION_VERSION,
} from './org-migrations.issue-verdict.ts';
import { ORG_SQLITE_MIGRATION_VERSIONS } from './org-migrations.ts';
import { CREATE_ISSUE_EXECUTIONS_SQL } from './org-sql.ts';

function columns(sqlite: Database, table: string): string[] {
  return (sqlite.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(
    (row) => row.name,
  );
}

describe('0073_issue_verdict', () => {
  test('is the last SQLite migration version', () => {
    expect(ISSUE_VERDICT_MIGRATION_VERSION).toBe('0073_issue_verdict');
    expect(ORG_SQLITE_MIGRATION_VERSIONS.at(-1)).toBe('0092_workflow_steps_pending_idempotency');
  });

  test('fresh issue_executions DDL declares a nullable verdict', () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec(CREATE_ISSUE_EXECUTIONS_SQL);
      expect(columns(sqlite, 'issue_executions')).toContain('verdict');
      expect(
        sqlite
          .query(`SELECT * FROM pragma_table_info('issue_executions') WHERE name = 'verdict'`)
          .get(),
      ).toMatchObject({ notnull: 0, dflt_value: null });
    } finally {
      sqlite.close();
    }
  });

  test('adds verdict to a legacy table, leaves existing rows NULL, and is idempotent', () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec(`
        CREATE TABLE issue_executions (
          id TEXT PRIMARY KEY NOT NULL,
          org_id TEXT NOT NULL,
          state TEXT NOT NULL,
          outcome TEXT
        )
      `);
      sqlite.run(
        `INSERT INTO issue_executions (id, org_id, state, outcome)
         VALUES ('exec-1', 'org-1', 'active', NULL)`,
      );

      applyIssueVerdictMigration(sqlite);
      applyIssueVerdictMigration(sqlite);

      expect(columns(sqlite, 'issue_executions')).toEqual([
        'id',
        'org_id',
        'state',
        'outcome',
        'verdict',
      ]);
      expect(sqlite.query(`SELECT id, verdict FROM issue_executions`).all()).toEqual([
        { id: 'exec-1', verdict: null },
      ]);
    } finally {
      sqlite.close();
    }
  });

  test('is a no-op without an issue_executions table', () => {
    const sqlite = new Database(':memory:');
    try {
      expect(() => applyIssueVerdictMigration(sqlite)).not.toThrow();
    } finally {
      sqlite.close();
    }
  });
});
