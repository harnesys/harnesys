export interface HookRunsTable {
  id: string;
  org_id: string;
  agent_id: string;
  hook_id: string;
  event: string;
  handler_type: string;
  status: string;
  duration_ms: number;
  summary: string | null;
  error_code: string | null;
  effects_json: string;
  run_id: string | null;
  thread_id: string | null;
  created_at: string;
}
