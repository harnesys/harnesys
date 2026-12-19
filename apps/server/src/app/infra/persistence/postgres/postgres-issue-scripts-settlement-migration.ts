import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_ISSUE_SCRIPTS_SETTLEMENT_MIGRATION: PostgresMigration = {
  version: '0088_board_scripts_settlement',
  statements: [
    `ALTER TABLE issue_script_runs ADD COLUMN IF NOT EXISTS handled_at text`,
    `UPDATE issue_script_runs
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
        )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS issue_script_runs_active_step_unique
      ON issue_script_runs(org_id, issue_id, step) WHERE status = 'running'`,
    `CREATE INDEX IF NOT EXISTS issue_script_runs_unhandled_idx
      ON issue_script_runs(org_id, status, handled_at, created_at)`,
    `UPDATE issue_script_runs
      SET handled_at = COALESCE(settled_at, updated_at)
      WHERE status <> 'running' AND handled_at IS NULL`,
  ],
};
