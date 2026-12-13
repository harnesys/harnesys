export const CREATE_RUN_ADMISSION_LEASES_SQL = `
CREATE TABLE IF NOT EXISTS run_admission_leases (
  run_id TEXT PRIMARY KEY NOT NULL,
  org_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  board_id TEXT,
  status_key TEXT,
  admitted_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS run_admission_leases_org_idx
  ON run_admission_leases(org_id);
CREATE INDEX IF NOT EXISTS run_admission_leases_agent_idx
  ON run_admission_leases(org_id, agent_id);
CREATE INDEX IF NOT EXISTS run_admission_leases_scope_idx
  ON run_admission_leases(org_id, board_id, status_key);
`;
