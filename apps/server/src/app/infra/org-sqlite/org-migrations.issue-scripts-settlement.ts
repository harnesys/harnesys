import type { Database } from 'bun:sqlite';
import { addColumns } from './org-migrations.columns.ts';

export const ISSUE_SCRIPTS_SETTLEMENT_MIGRATION_VERSION = '0088_board_scripts_settlement';

const ACTIVE_STEP_CLEANUP_SQL = `
  UPDATE issue_script_runs
    SET status = 'failed',
        outcome = 'failed',
        summary = COALESCE(summary, 'duplicate running script run interrupted by migration'),
        settled_at = COALESCE(settled_at, updated_at),
        updated_at = updated_at
    WHERE status = 'running'
      AND id NOT IN (
        SELECT id FROM (
          SELECT id, ROW_NUMBER() OVER (
            PARTITION BY org_id, issue_id, step ORDER BY created_at DESC, id DESC
          ) AS rn
          FROM issue_script_runs
          WHERE status = 'running'
        ) WHERE rn = 1
      );
`;

const SETTLEMENT_INDEXES_SQL = `
  CREATE UNIQUE INDEX IF NOT EXISTS issue_script_runs_active_step_unique
    ON issue_script_runs(org_id, issue_id, step) WHERE status = 'running';
  CREATE INDEX IF NOT EXISTS issue_script_runs_unhandled_idx
    ON issue_script_runs(org_id, status, handled_at, created_at);
  UPDATE issue_script_runs
    SET handled_at = COALESCE(settled_at, updated_at)
    WHERE status <> 'running' AND handled_at IS NULL;
`;

/** Runs before CREATE_ISSUE_SCRIPT_RUNS_SQL so an existing 0087 table gains handled_at first. */
export function migrateExistingIssueScriptRuns(
  exec: (sql: string) => void,
  all?: (sql: string) => Array<{ name: string }>,
): void {
  if (!all) {
    return;
  }
  const columns = all('PRAGMA table_info(issue_script_runs)') as Array<{ name?: string }>;
  if (columns.length === 0) {
    return;
  }
  if (!columns.some((column) => column.name === 'handled_at')) {
    exec('ALTER TABLE issue_script_runs ADD COLUMN handled_at TEXT');
  }
  const indexes = all(
    "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'issue_script_runs' AND name = 'issue_script_runs_active_step_unique'",
  ) as Array<{ name?: string }>;
  if (indexes.length === 0) {
    exec(ACTIVE_STEP_CLEANUP_SQL);
  }
  exec(SETTLEMENT_INDEXES_SQL);
}

export function applyIssueScriptsSettlementMigration(sqlite: Database): void {
  addColumns(sqlite, 'issue_script_runs', [{ name: 'handled_at', ddl: 'TEXT' }]);
  sqlite.exec(`
${ACTIVE_STEP_CLEANUP_SQL}
${SETTLEMENT_INDEXES_SQL}
  `);
}
