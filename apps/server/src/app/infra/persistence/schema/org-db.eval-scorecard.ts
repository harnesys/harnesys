export interface EvalScorecardsTable {
  org_id: string;
  id: string;
  bench_id: string;
  suite_key: string;
  suite_version: number;
  suite_hash: string;
  variant_id: string;
  variant_hash: string;
  agent_id: string | null;
  created_by_user_id: string;
  payload_json: string;
  created_at: string;
}
