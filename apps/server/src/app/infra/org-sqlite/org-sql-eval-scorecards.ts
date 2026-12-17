export const CREATE_EVAL_SCORECARDS_SQL = `
CREATE TABLE IF NOT EXISTS eval_scorecards (
  org_id TEXT NOT NULL,
  id TEXT NOT NULL,
  bench_id TEXT NOT NULL,
  suite_key TEXT NOT NULL,
  suite_version INTEGER NOT NULL,
  suite_hash TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  variant_hash TEXT NOT NULL,
  agent_id TEXT,
  created_by_user_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (org_id, id)
);
CREATE INDEX IF NOT EXISTS eval_scorecards_org_created_idx
  ON eval_scorecards(org_id, created_at);
CREATE INDEX IF NOT EXISTS eval_scorecards_org_agent_idx
  ON eval_scorecards(org_id, agent_id);
CREATE INDEX IF NOT EXISTS eval_scorecards_org_variant_hash_idx
  ON eval_scorecards(org_id, variant_hash);
`;

export const EVAL_SCORECARDS_NEW_TABLE_SQL = [CREATE_EVAL_SCORECARDS_SQL] as const;
