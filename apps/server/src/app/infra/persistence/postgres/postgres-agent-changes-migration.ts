import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_AGENT_CHANGES_MIGRATION: PostgresMigration = {
  version: '0063_agent_changes',
  statements: [
    `CREATE TABLE IF NOT EXISTS agent_changes (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  id text PRIMARY KEY,
  agent_id text NOT NULL,
  actor_kind text NOT NULL,
  actor_id text NOT NULL,
  run_id text,
  thread_id text,
  operation text NOT NULL,
  status text NOT NULL,
  reason text NOT NULL,
  diff_json text NOT NULL,
  capability_delta_json text NOT NULL,
  approval_id text,
  expires_at text,
  requested_at text NOT NULL,
  applied_at text,
  reverted_at text
)`,
    `CREATE INDEX IF NOT EXISTS agent_changes_agent_idx
  ON agent_changes(org_id, agent_id, requested_at)`,
    `CREATE INDEX IF NOT EXISTS agent_changes_status_expiry_idx
  ON agent_changes(org_id, status, expires_at)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS agent_changes_approval_unique
  ON agent_changes(approval_id) WHERE approval_id IS NOT NULL`,
  ],
};
