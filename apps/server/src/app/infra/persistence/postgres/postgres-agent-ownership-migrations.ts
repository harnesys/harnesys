import type { PostgresMigration } from './postgres-migration-runner.ts';

const AGENT_OWNERSHIP_MIGRATION: PostgresMigration = {
  version: '0051_agent_ownership',
  statements: [
    `CREATE TABLE IF NOT EXISTS agent_owner_backfill_state (
  org_id text PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('applied','skipped')),
  reason text,
  active_people integer NOT NULL,
  owner_candidates integer NOT NULL,
  updated_agents integer NOT NULL,
  decided_at text NOT NULL
)`,
    `CREATE TABLE IF NOT EXISTS team_bootstrap_runs (
  id text PRIMARY KEY,
  org_id text NOT NULL,
  status text NOT NULL,
  detail text,
  created_at text NOT NULL,
  finished_at text
)`,
  ],
};

export const ORG_AGENT_OWNERSHIP_MIGRATIONS: readonly PostgresMigration[] = [
  AGENT_OWNERSHIP_MIGRATION,
];
