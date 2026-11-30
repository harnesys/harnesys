export const CREATE_HOST_CONNECTIONS_SQL = `
CREATE TABLE IF NOT EXISTS host_connections (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  transport TEXT NOT NULL,
  config_json TEXT NOT NULL,
  host_keys_json TEXT NOT NULL DEFAULT '[]',
  node_id TEXT,
  fleet_json TEXT,
  facts_json TEXT,
  status_json TEXT NOT NULL DEFAULT '{"state":"idle"}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS host_connections_org_name
  ON host_connections(org_id, name);
`;

export const CREATE_HOST_JOBS_SQL = `
CREATE TABLE IF NOT EXISTS host_jobs (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  host_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  state TEXT NOT NULL,
  steps_json TEXT NOT NULL DEFAULT '[]',
  log_text TEXT NOT NULL DEFAULT '',
  seq INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS host_jobs_org_idx ON host_jobs(org_id, started_at);
CREATE INDEX IF NOT EXISTS host_jobs_host_idx ON host_jobs(host_id, started_at);
`;
