export const CREATE_AGENT_OWNER_BACKFILL_STATE_SQL = `
CREATE TABLE IF NOT EXISTS agent_owner_backfill_state (
  org_id           TEXT PRIMARY KEY,
  status           TEXT NOT NULL CHECK (status IN ('applied','skipped')),
  reason           TEXT,
  active_people    INTEGER NOT NULL,
  owner_candidates INTEGER NOT NULL,
  updated_agents   INTEGER NOT NULL,
  decided_at       TEXT NOT NULL
);
`;

export const CREATE_TEAM_BOOTSTRAP_RUNS_SQL = `
CREATE TABLE IF NOT EXISTS team_bootstrap_runs (
  id          TEXT PRIMARY KEY,
  org_id      TEXT NOT NULL,
  status      TEXT NOT NULL,
  detail      TEXT,
  created_at  TEXT NOT NULL,
  finished_at TEXT
);
`;
