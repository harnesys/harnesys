export const CREATE_EVAL_BENCHES_SQL = `
CREATE TABLE IF NOT EXISTS eval_benches (
  org_id TEXT NOT NULL,
  id TEXT NOT NULL,
  title TEXT NOT NULL,
  prompt TEXT NOT NULL,
  status TEXT NOT NULL,
  next_event_seq INTEGER NOT NULL DEFAULT 0,
  verdict_outcome TEXT NOT NULL,
  verdict_winner_participant_id TEXT,
  verdict_notes TEXT NOT NULL,
  verdict_updated_at TEXT,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT,
  repeat_count INTEGER NOT NULL DEFAULT 1,
  suite_snapshot_json TEXT,
  options_json TEXT NOT NULL DEFAULT '{}',
  budget_json TEXT NOT NULL DEFAULT '{}',
  origin_kind TEXT NOT NULL DEFAULT 'user',
  origin_agent_id TEXT,
  origin_thread_id TEXT,
  origin_run_id TEXT,
  iteration_of_bench_id TEXT,
  started_at TEXT,
  deadline_at TEXT,
  cost_cap_unverified INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  PRIMARY KEY (org_id, id)
);
CREATE INDEX IF NOT EXISTS eval_benches_org_created_idx
  ON eval_benches(org_id, created_at);
`;

export const CREATE_EVAL_PARTICIPANTS_SQL = `
CREATE TABLE IF NOT EXISTS eval_participants (
  org_id TEXT NOT NULL,
  id TEXT NOT NULL,
  bench_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  kind TEXT NOT NULL,
  agent_id TEXT,
  runner_id TEXT,
  variant_id TEXT,
  model TEXT,
  effort TEXT,
  variant TEXT,
  label TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (org_id, id),
  UNIQUE (org_id, bench_id, position)
);
CREATE INDEX IF NOT EXISTS eval_participants_org_bench_idx
  ON eval_participants(org_id, bench_id);
`;

export const EVAL_RUN_TRIAL_COLUMN_NAMES = ['trial_id', 'case_id', 'repeat_index'] as const;

export const CREATE_EVAL_RUN_TRIAL_INDEXES_SQL = `
CREATE UNIQUE INDEX IF NOT EXISTS eval_runs_trial_attempt_unique
  ON eval_runs(org_id, bench_id, trial_id, attempt)
  WHERE trial_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS eval_runs_bench_status_idx
  ON eval_runs(org_id, bench_id, status);
`;

export const CREATE_EVAL_RUNS_SQL = `
CREATE TABLE IF NOT EXISTS eval_runs (
  org_id TEXT NOT NULL,
  id TEXT NOT NULL,
  bench_id TEXT NOT NULL,
  participant_id TEXT NOT NULL,
  attempt INTEGER NOT NULL,
  status TEXT NOT NULL,
  prompt TEXT NOT NULL,
  trial_id TEXT,
  case_id TEXT,
  repeat_index INTEGER NOT NULL DEFAULT 1,
  started_at TEXT,
  ended_at TEXT,
  wall_time_ms INTEGER,
  steps INTEGER NOT NULL DEFAULT 0,
  tool_calls INTEGER NOT NULL DEFAULT 0,
  tool_errors INTEGER NOT NULL DEFAULT 0,
  input_tokens INTEGER,
  output_tokens INTEGER,
  cache_read_tokens INTEGER,
  cache_write_tokens INTEGER,
  reasoning_tokens INTEGER,
  cost_usd REAL,
  cost_basis TEXT NOT NULL DEFAULT 'unavailable',
  final_text TEXT,
  error_code TEXT,
  error_message TEXT,
  thread_id TEXT,
  thread_run_id TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (org_id, id),
  UNIQUE (org_id, bench_id, participant_id, attempt)
);
CREATE UNIQUE INDEX IF NOT EXISTS eval_runs_active_unique
  ON eval_runs(org_id, bench_id, participant_id)
  WHERE status IN ('pending', 'running');
CREATE INDEX IF NOT EXISTS eval_runs_attempt_idx
  ON eval_runs(org_id, bench_id, participant_id, attempt);
${CREATE_EVAL_RUN_TRIAL_INDEXES_SQL}`;

export const CREATE_EVAL_EVENTS_SQL = `
CREATE TABLE IF NOT EXISTS eval_events (
  org_id TEXT NOT NULL,
  bench_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  run_id TEXT NOT NULL,
  participant_id TEXT NOT NULL,
  type TEXT NOT NULL,
  at TEXT NOT NULL,
  trial_id TEXT,
  case_id TEXT,
  repeat_index INTEGER,
  payload_json TEXT NOT NULL,
  stats_json TEXT NOT NULL,
  PRIMARY KEY (org_id, bench_id, seq)
);
`;
