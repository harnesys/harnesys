import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_ISSUE_SCRIPTS_MIGRATION: PostgresMigration = {
  version: '0087_board_scripts',
  statements: [
    `CREATE TABLE IF NOT EXISTS issue_script_runs (
  id text PRIMARY KEY NOT NULL,
  org_id text NOT NULL,
  board_id text NOT NULL,
  issue_id text NOT NULL,
  rule_id text,
  step text NOT NULL,
  command text NOT NULL,
  script_json text NOT NULL,
  phase text NOT NULL,
  comment text NOT NULL,
  verdicts_json text NOT NULL DEFAULT '[]',
  requested_status text NOT NULL,
  status text NOT NULL,
  outcome text,
  verdict text,
  exit_code integer,
  duration_ms integer,
  summary text,
  diagnostics_json text,
  stdout_tail text,
  stderr_tail text,
  cwd text,
  matched_rule_id text,
  idempotency_key text NOT NULL,
  created_at text NOT NULL,
  started_at text,
  settled_at text,
  updated_at text NOT NULL
)`,
    `CREATE INDEX IF NOT EXISTS issue_script_runs_issue_idx
  ON issue_script_runs(org_id, issue_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS issue_script_runs_status_idx
  ON issue_script_runs(org_id, status)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS issue_script_runs_idempotency_key_unique
  ON issue_script_runs(org_id, idempotency_key)`,
  ],
};
