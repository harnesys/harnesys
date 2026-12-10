import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_ISSUE_RELIABILITY_MIGRATION: PostgresMigration = {
  version: '0067_issue_reliability',
  statements: [
    'ALTER TABLE issues ADD COLUMN IF NOT EXISTS status_entered_at text',
    'ALTER TABLE issues ADD COLUMN IF NOT EXISTS client_key text',
    'ALTER TABLE issue_executions ADD COLUMN IF NOT EXISTS outcome text',
    'ALTER TABLE issue_executions ADD COLUMN IF NOT EXISTS stop_reason text',
    'ALTER TABLE issue_executions ADD COLUMN IF NOT EXISTS settled_at text',
    'ALTER TABLE issue_boards ADD COLUMN IF NOT EXISTS max_runs_per_status integer NOT NULL DEFAULT 10',
    'ALTER TABLE board_statuses ADD COLUMN IF NOT EXISTS max_runs_per_status integer',
    `CREATE INDEX IF NOT EXISTS issue_executions_attempts_idx
  ON issue_executions(org_id, issue_id, requested_status, state)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS issues_board_client_key_unique
  ON issues(org_id, board_id, client_key)`,
    `UPDATE board_rules
  SET trigger_payload = jsonb_set(
    trigger_payload::jsonb,
    '{outcomes}',
    '["completed","failed","budget-exhausted"]'::jsonb
  )::text
  WHERE trigger_type = 'run_settled'
    AND trigger_payload::jsonb -> 'outcomes' IS NULL`,
  ],
};
