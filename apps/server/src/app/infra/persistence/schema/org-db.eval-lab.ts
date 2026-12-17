import type { Generated } from 'kysely';

export interface EvalVariantsTable {
  org_id: string;
  id: string;
  name: string;
  hash: string;
  source_kind: string;
  source_agent_id: string | null;
  base_variant_id: string | null;
  patch_json: string | null;
  snapshot_json: string;
  created_by_user_id: string;
  created_at: string;
}

export interface EvalSuitesTable {
  org_id: string;
  id: string;
  name: string;
  description: Generated<string>;
  source_kind: string;
  latest_version: number;
  created_by_user_id: string;
  created_at: string;
  updated_at: string;
}

export interface EvalSuiteVersionsTable {
  org_id: string;
  id: string;
  suite_id: string;
  version: number;
  hash: string;
  definition_json: string;
  created_by_user_id: string;
  created_at: string;
}

export interface EvalTrialsTable {
  org_id: string;
  id: string;
  bench_id: string;
  participant_id: string;
  case_id: string;
  repeat_index: number;
  created_at: string;
}

export interface EvalScoresTable {
  org_id: string;
  id: string;
  bench_id: string;
  trial_id: string;
  run_id: string;
  participant_id: string;
  case_id: string;
  repeat_index: number;
  criterion_key: string;
  grader_kind: string;
  grader_id: string;
  grader_version: string;
  passed: number | null;
  score: number | null;
  confidence: number | null;
  rationale: string;
  evidence_json: string;
  provenance_json: string;
  created_at: string;
}

export interface EvalTrialArtifactsTable {
  org_id: string;
  id: string;
  bench_id: string;
  trial_id: string;
  run_id: string;
  kind: string;
  path: string;
  sha256: string;
  size_bytes: number;
  content_text: string | null;
  truncated: Generated<number>;
  created_at: string;
}

export interface EvalPromotionsTable {
  org_id: string;
  id: string;
  variant_id: string;
  target_kind: string;
  target_agent_id: string | null;
  created_agent_id: string | null;
  promoted_by_user_id: string;
  created_at: string;
}

export interface EvalLabTables {
  eval_variants: EvalVariantsTable;
  eval_suites: EvalSuitesTable;
  eval_suite_versions: EvalSuiteVersionsTable;
  eval_trials: EvalTrialsTable;
  eval_scores: EvalScoresTable;
  eval_trial_artifacts: EvalTrialArtifactsTable;
  eval_promotions: EvalPromotionsTable;
}
