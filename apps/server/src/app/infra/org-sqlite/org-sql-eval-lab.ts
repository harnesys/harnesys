export const CREATE_EVAL_VARIANTS_SQL = `
CREATE TABLE IF NOT EXISTS eval_variants (
  org_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  hash TEXT NOT NULL,
  source_kind TEXT NOT NULL,
  source_agent_id TEXT,
  base_variant_id TEXT,
  patch_json TEXT,
  snapshot_json TEXT NOT NULL,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (org_id, id)
);
CREATE INDEX IF NOT EXISTS eval_variants_org_hash_idx
  ON eval_variants(org_id, hash);
CREATE INDEX IF NOT EXISTS eval_variants_org_source_agent_idx
  ON eval_variants(org_id, source_agent_id);
`;

export const CREATE_EVAL_SUITES_SQL = `
CREATE TABLE IF NOT EXISTS eval_suites (
  org_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  source_kind TEXT NOT NULL,
  latest_version INTEGER NOT NULL,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (org_id, id),
  UNIQUE (org_id, name)
);
`;

export const CREATE_EVAL_SUITE_VERSIONS_SQL = `
CREATE TABLE IF NOT EXISTS eval_suite_versions (
  org_id TEXT NOT NULL,
  id TEXT NOT NULL,
  suite_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  hash TEXT NOT NULL,
  definition_json TEXT NOT NULL,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (org_id, id),
  UNIQUE (org_id, suite_id, version)
);
`;

export const CREATE_EVAL_TRIALS_SQL = `
CREATE TABLE IF NOT EXISTS eval_trials (
  org_id TEXT NOT NULL,
  id TEXT NOT NULL,
  bench_id TEXT NOT NULL,
  participant_id TEXT NOT NULL,
  case_id TEXT NOT NULL,
  repeat_index INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (org_id, id),
  UNIQUE (org_id, bench_id, participant_id, case_id, repeat_index)
);
CREATE INDEX IF NOT EXISTS eval_trials_org_bench_idx
  ON eval_trials(org_id, bench_id);
`;

export const CREATE_EVAL_SCORES_SQL = `
CREATE TABLE IF NOT EXISTS eval_scores (
  org_id TEXT NOT NULL,
  id TEXT NOT NULL,
  bench_id TEXT NOT NULL,
  trial_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  participant_id TEXT NOT NULL,
  case_id TEXT NOT NULL,
  repeat_index INTEGER NOT NULL,
  criterion_key TEXT NOT NULL,
  grader_kind TEXT NOT NULL,
  grader_id TEXT NOT NULL,
  grader_version TEXT NOT NULL,
  passed INTEGER,
  score REAL,
  confidence REAL,
  rationale TEXT NOT NULL,
  evidence_json TEXT NOT NULL,
  provenance_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (org_id, id)
);
CREATE INDEX IF NOT EXISTS eval_scores_org_trial_idx
  ON eval_scores(org_id, trial_id, created_at);
CREATE INDEX IF NOT EXISTS eval_scores_org_bench_idx
  ON eval_scores(org_id, bench_id);
`;

export const CREATE_EVAL_TRIAL_ARTIFACTS_SQL = `
CREATE TABLE IF NOT EXISTS eval_trial_artifacts (
  org_id TEXT NOT NULL,
  id TEXT NOT NULL,
  bench_id TEXT NOT NULL,
  trial_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  path TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  content_text TEXT,
  truncated INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  PRIMARY KEY (org_id, id)
);
CREATE INDEX IF NOT EXISTS eval_trial_artifacts_org_run_idx
  ON eval_trial_artifacts(org_id, run_id);
`;

export const CREATE_EVAL_PROMOTIONS_SQL = `
CREATE TABLE IF NOT EXISTS eval_promotions (
  org_id TEXT NOT NULL,
  id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  target_kind TEXT NOT NULL,
  target_agent_id TEXT,
  created_agent_id TEXT,
  promoted_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (org_id, id)
);
CREATE INDEX IF NOT EXISTS eval_promotions_org_variant_idx
  ON eval_promotions(org_id, variant_id);
`;

export const EVAL_LAB_NEW_TABLE_SQL = [
  CREATE_EVAL_VARIANTS_SQL,
  CREATE_EVAL_SUITES_SQL,
  CREATE_EVAL_SUITE_VERSIONS_SQL,
  CREATE_EVAL_TRIALS_SQL,
  CREATE_EVAL_SCORES_SQL,
  CREATE_EVAL_TRIAL_ARTIFACTS_SQL,
  CREATE_EVAL_PROMOTIONS_SQL,
] as const;
