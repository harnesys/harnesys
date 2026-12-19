import type { Generated } from 'kysely';
import type { EvalLabTables } from './org-db.eval-lab.ts';
import type { EvalScorecardsTable } from './org-db.eval-scorecard.ts';

export type * from './org-db.eval-lab.ts';
export type { EvalScorecardsTable } from './org-db.eval-scorecard.ts';

export interface EvalBenchesTable {
  org_id: string;
  id: string;
  title: string;
  prompt: string;
  status: string;
  next_event_seq: Generated<number>;
  verdict_outcome: string;
  verdict_winner_participant_id: string | null;
  verdict_notes: string;
  verdict_updated_at: string | null;
  created_by_user_id: string;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  repeat_count: Generated<number>;
  suite_snapshot_json: string | null;
  options_json: Generated<string>;
  budget_json: Generated<string>;
  origin_kind: Generated<string>;
  origin_agent_id: string | null;
  origin_thread_id: string | null;
  origin_run_id: string | null;
  iteration_of_bench_id: string | null;
  started_at: string | null;
  deadline_at: string | null;
  cost_cap_unverified: Generated<number>;
  archived_at: string | null;
}

export interface EvalParticipantsTable {
  org_id: string;
  id: string;
  bench_id: string;
  position: number;
  kind: string;
  agent_id: string | null;
  runner_id: string | null;
  variant_id: string | null;
  model: string | null;
  effort: string | null;
  variant: string | null;
  label: string;
  created_at: string;
}

export interface EvalRunsTable {
  org_id: string;
  id: string;
  bench_id: string;
  participant_id: string;
  attempt: number;
  status: string;
  prompt: string;
  trial_id: string | null;
  case_id: string | null;
  repeat_index: Generated<number>;
  started_at: string | null;
  ended_at: string | null;
  wall_time_ms: number | null;
  steps: Generated<number>;
  tool_calls: Generated<number>;
  tool_errors: Generated<number>;
  input_tokens: number | null;
  output_tokens: number | null;
  cache_read_tokens: number | null;
  cache_write_tokens: number | null;
  reasoning_tokens: number | null;
  cost_usd: number | null;
  cost_basis: Generated<string>;
  final_text: string | null;
  error_code: string | null;
  error_message: string | null;
  thread_id: string | null;
  thread_run_id: string | null;
  created_at: string;
}

export interface EvalEventsTable {
  org_id: string;
  bench_id: string;
  seq: number;
  run_id: string;
  participant_id: string;
  type: string;
  at: string;
  trial_id: string | null;
  case_id: string | null;
  repeat_index: number | null;
  payload_json: string;
  stats_json: string;
}

export interface EvalTables extends EvalLabTables {
  eval_scorecards: EvalScorecardsTable;
  eval_benches: EvalBenchesTable;
  eval_participants: EvalParticipantsTable;
  eval_runs: EvalRunsTable;
  eval_events: EvalEventsTable;
}
