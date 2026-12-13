export const CREATE_GUARD_FINDINGS_SQL = `
CREATE TABLE IF NOT EXISTS guard_findings (
  id TEXT PRIMARY KEY NOT NULL,
  org_id TEXT NOT NULL,
  ts TEXT NOT NULL,
  seam TEXT NOT NULL,
  action TEXT NOT NULL,
  planned_action TEXT,
  dry_run INTEGER NOT NULL DEFAULT 0,
  released_at TEXT,
  agent_id TEXT,
  thread_id TEXT,
  run_id TEXT,
  tool TEXT,
  origin TEXT,
  label TEXT,
  score REAL,
  skipped TEXT,
  signals_json TEXT NOT NULL DEFAULT '[]',
  line INTEGER,
  excerpt TEXT,
  content_hash TEXT NOT NULL,
  usage_id TEXT,
  model TEXT
);
CREATE INDEX IF NOT EXISTS guard_findings_org_ts_idx
  ON guard_findings(org_id, ts);
CREATE INDEX IF NOT EXISTS guard_findings_org_action_ts_idx
  ON guard_findings(org_id, action, ts);
CREATE INDEX IF NOT EXISTS guard_findings_org_seam_ts_idx
  ON guard_findings(org_id, seam, ts);

CREATE TABLE IF NOT EXISTS guard_releases (
  org_id TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  finding_id TEXT,
  released_at TEXT NOT NULL,
  released_by TEXT,
  PRIMARY KEY (org_id, content_hash)
);
`;
