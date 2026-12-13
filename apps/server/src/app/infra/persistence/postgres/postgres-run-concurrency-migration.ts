import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_RUN_CONCURRENCY_MIGRATION: PostgresMigration = {
  version: '0074_run_concurrency',
  statements: [
    'ALTER TABLE issue_boards ADD COLUMN IF NOT EXISTS max_concurrent_runs integer',
    'ALTER TABLE board_statuses ADD COLUMN IF NOT EXISTS max_concurrent_runs integer',
    'ALTER TABLE llm_providers ADD COLUMN IF NOT EXISTS max_concurrent integer',
    `CREATE TABLE IF NOT EXISTS run_admission_leases (
  run_id text PRIMARY KEY NOT NULL,
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  agent_id text NOT NULL,
  board_id text,
  status_key text,
  admitted_at text NOT NULL
)`,
    `CREATE INDEX IF NOT EXISTS run_admission_leases_org_idx
  ON run_admission_leases(org_id)`,
    `CREATE INDEX IF NOT EXISTS run_admission_leases_agent_idx
  ON run_admission_leases(org_id, agent_id)`,
    `CREATE INDEX IF NOT EXISTS run_admission_leases_scope_idx
  ON run_admission_leases(org_id, board_id, status_key)`,
    `CREATE INDEX IF NOT EXISTS pending_placements_org_idx
  ON pending_placements(org_id, created_at, run_id)`,
  ],
};
