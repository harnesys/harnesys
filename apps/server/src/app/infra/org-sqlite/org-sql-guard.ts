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
  hits_json TEXT NOT NULL DEFAULT '[]',
  line INTEGER,
  excerpt TEXT,
  content_hash TEXT NOT NULL,
  usage_id TEXT,
  model TEXT,
  model_id TEXT,
  rubric_hash TEXT
);
CREATE INDEX IF NOT EXISTS guard_findings_org_ts_idx
  ON guard_findings(org_id, ts);
CREATE INDEX IF NOT EXISTS guard_findings_org_action_ts_idx
  ON guard_findings(org_id, action, ts);
CREATE INDEX IF NOT EXISTS guard_findings_org_seam_ts_idx
  ON guard_findings(org_id, seam, ts);

CREATE TABLE IF NOT EXISTS guard_verdicts (
  org_id TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  profile_hash TEXT NOT NULL,
  label TEXT NOT NULL,
  score REAL NOT NULL,
  model TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (org_id, content_hash, profile_hash)
);
CREATE INDEX IF NOT EXISTS guard_verdicts_org_expires_idx
  ON guard_verdicts(org_id, expires_at);

CREATE TABLE IF NOT EXISTS guard_releases (
  org_id TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  finding_id TEXT,
  released_at TEXT NOT NULL,
  released_by TEXT,
  seam TEXT,
  label TEXT,
  score REAL,
  tool TEXT,
  PRIMARY KEY (org_id, content_hash)
);
`;

export function migrateGuardFindingColumns(
  exec: (sql: string) => void,
  all: (sql: string) => { name: string }[],
): void {
  const present = new Set(all('PRAGMA table_info(guard_findings)').map((column) => column.name));
  if (present.size === 0) {
    return;
  }
  const columns = ["hits_json TEXT NOT NULL DEFAULT '[]'", 'model_id TEXT', 'rubric_hash TEXT'];
  for (const column of columns) {
    const name = column.split(' ')[0] ?? column;
    if (!present.has(name)) {
      exec(`ALTER TABLE guard_findings ADD COLUMN ${column}`);
    }
  }
}

export function migrateGuardReleaseColumns(
  exec: (sql: string) => void,
  all: (sql: string) => { name: string }[],
): void {
  const present = new Set(all('PRAGMA table_info(guard_releases)').map((column) => column.name));
  if (present.size === 0) {
    return;
  }
  for (const column of ['seam TEXT', 'label TEXT', 'score REAL', 'tool TEXT']) {
    const name = column.split(' ')[0] ?? column;
    if (!present.has(name)) {
      exec(`ALTER TABLE guard_releases ADD COLUMN ${column}`);
    }
  }
}
