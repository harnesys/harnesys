import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_EVAL_LAB_MIGRATION: PostgresMigration = {
  version: '0084_eval_lab',
  statements: [
    `ALTER TABLE eval_benches ADD COLUMN IF NOT EXISTS repeat_count integer NOT NULL DEFAULT 1`,
    `ALTER TABLE eval_benches ADD COLUMN IF NOT EXISTS suite_snapshot_json text`,
    `ALTER TABLE eval_benches ADD COLUMN IF NOT EXISTS options_json text NOT NULL DEFAULT '{}'`,
    `ALTER TABLE eval_benches ADD COLUMN IF NOT EXISTS budget_json text NOT NULL DEFAULT '{}'`,
    `ALTER TABLE eval_benches ADD COLUMN IF NOT EXISTS origin_kind text NOT NULL DEFAULT 'user'`,
    `ALTER TABLE eval_benches ADD COLUMN IF NOT EXISTS origin_agent_id text`,
    `ALTER TABLE eval_benches ADD COLUMN IF NOT EXISTS origin_thread_id text`,
    `ALTER TABLE eval_benches ADD COLUMN IF NOT EXISTS origin_run_id text`,
    `ALTER TABLE eval_benches ADD COLUMN IF NOT EXISTS iteration_of_bench_id text`,
    `ALTER TABLE eval_benches ADD COLUMN IF NOT EXISTS started_at text`,
    `ALTER TABLE eval_benches ADD COLUMN IF NOT EXISTS deadline_at text`,
    `ALTER TABLE eval_benches ADD COLUMN IF NOT EXISTS cost_cap_unverified integer NOT NULL DEFAULT 0`,
    `ALTER TABLE eval_participants ADD COLUMN IF NOT EXISTS variant_id text`,
    `ALTER TABLE eval_runs ADD COLUMN IF NOT EXISTS trial_id text`,
    `ALTER TABLE eval_runs ADD COLUMN IF NOT EXISTS case_id text`,
    `ALTER TABLE eval_runs ADD COLUMN IF NOT EXISTS repeat_index integer NOT NULL DEFAULT 1`,
    `ALTER TABLE eval_events ADD COLUMN IF NOT EXISTS trial_id text`,
    `ALTER TABLE eval_events ADD COLUMN IF NOT EXISTS case_id text`,
    `ALTER TABLE eval_events ADD COLUMN IF NOT EXISTS repeat_index integer`,
    `CREATE UNIQUE INDEX IF NOT EXISTS eval_runs_trial_attempt_unique
  ON eval_runs(org_id, bench_id, trial_id, attempt)
  WHERE trial_id IS NOT NULL`,
    `CREATE INDEX IF NOT EXISTS eval_runs_bench_status_idx
  ON eval_runs(org_id, bench_id, status)`,
    `CREATE TABLE IF NOT EXISTS eval_variants (
  org_id text NOT NULL,
  id text NOT NULL,
  name text NOT NULL,
  hash text NOT NULL,
  source_kind text NOT NULL,
  source_agent_id text,
  base_variant_id text,
  patch_json text,
  snapshot_json text NOT NULL,
  created_by_user_id text NOT NULL,
  created_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE INDEX IF NOT EXISTS eval_variants_org_hash_idx
  ON eval_variants(org_id, hash)`,
    `CREATE INDEX IF NOT EXISTS eval_variants_org_source_agent_idx
  ON eval_variants(org_id, source_agent_id)`,
    `CREATE TABLE IF NOT EXISTS eval_suites (
  org_id text NOT NULL,
  id text NOT NULL,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  source_kind text NOT NULL,
  latest_version integer NOT NULL,
  created_by_user_id text NOT NULL,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id),
  UNIQUE (org_id, name)
)`,
    `CREATE TABLE IF NOT EXISTS eval_suite_versions (
  org_id text NOT NULL,
  id text NOT NULL,
  suite_id text NOT NULL,
  version integer NOT NULL,
  hash text NOT NULL,
  definition_json text NOT NULL,
  created_by_user_id text NOT NULL,
  created_at text NOT NULL,
  PRIMARY KEY (org_id, id),
  UNIQUE (org_id, suite_id, version)
)`,
    `CREATE TABLE IF NOT EXISTS eval_trials (
  org_id text NOT NULL,
  id text NOT NULL,
  bench_id text NOT NULL,
  participant_id text NOT NULL,
  case_id text NOT NULL,
  repeat_index integer NOT NULL,
  created_at text NOT NULL,
  PRIMARY KEY (org_id, id),
  UNIQUE (org_id, bench_id, participant_id, case_id, repeat_index)
)`,
    `CREATE INDEX IF NOT EXISTS eval_trials_org_bench_idx
  ON eval_trials(org_id, bench_id)`,
    `CREATE TABLE IF NOT EXISTS eval_scores (
  org_id text NOT NULL,
  id text NOT NULL,
  bench_id text NOT NULL,
  trial_id text NOT NULL,
  run_id text NOT NULL,
  participant_id text NOT NULL,
  case_id text NOT NULL,
  repeat_index integer NOT NULL,
  criterion_key text NOT NULL,
  grader_kind text NOT NULL,
  grader_id text NOT NULL,
  grader_version text NOT NULL,
  passed integer,
  score double precision,
  confidence double precision,
  rationale text NOT NULL,
  evidence_json text NOT NULL,
  provenance_json text NOT NULL,
  created_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE INDEX IF NOT EXISTS eval_scores_org_trial_idx
  ON eval_scores(org_id, trial_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS eval_scores_org_bench_idx
  ON eval_scores(org_id, bench_id)`,
    `CREATE TABLE IF NOT EXISTS eval_trial_artifacts (
  org_id text NOT NULL,
  id text NOT NULL,
  bench_id text NOT NULL,
  trial_id text NOT NULL,
  run_id text NOT NULL,
  kind text NOT NULL,
  path text NOT NULL,
  sha256 text NOT NULL,
  size_bytes integer NOT NULL,
  content_text text,
  truncated integer NOT NULL DEFAULT 0,
  created_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE INDEX IF NOT EXISTS eval_trial_artifacts_org_run_idx
  ON eval_trial_artifacts(org_id, run_id)`,
    `CREATE TABLE IF NOT EXISTS eval_promotions (
  org_id text NOT NULL,
  id text NOT NULL,
  variant_id text NOT NULL,
  target_kind text NOT NULL,
  target_agent_id text,
  created_agent_id text,
  promoted_by_user_id text NOT NULL,
  created_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE INDEX IF NOT EXISTS eval_promotions_org_variant_idx
  ON eval_promotions(org_id, variant_id)`,
  ],
};
