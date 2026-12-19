export interface IssueBoardsTable {
  id: string;
  org_id: string;
  name: string;
  description: string;
  color: string;
  icon: string;
  status: string;
  archived_at: string | null;
  department_id: string | null;
  max_runs_per_status: number | null;
  max_concurrent_runs: number | null;
  created_at: string;
  updated_at: string;
}

export interface BoardStatusesTable {
  id: string;
  org_id: string;
  board_id: string;
  key: string;
  label: string;
  category: string;
  order: number;
  color: string | null;
  is_entry: number;
  max_runs_per_status: number | null;
  max_concurrent_runs: number | null;
}

export interface BoardRulesTable {
  id: string;
  org_id: string;
  board_id: string;
  name: string | null;
  trigger_type: string;
  trigger_payload: string;
  conditions: string;
  guards: string;
  actions: string;
  position: number;
  enabled: number;
  created_by_user_id: string | null;
  created_by_actor_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface IssuesTable {
  id: string;
  org_id: string;
  board_id: string;
  title: string;
  description: string;
  status_key: string;
  priority: number;
  type: string;
  assignee_actor_id: string | null;
  assigned_by_actor_id: string | null;
  assigned_at: string | null;
  created_by_actor_id: string | null;
  labels: string;
  parent_issue_id: string | null;
  start_date: string | null;
  due_date: string | null;
  closed_at: string | null;
  fire_trail: string;
  blocked_reason: string | null;
  retry_at: string | null;
  source_id: string | null;
  workspace_subpath: string | null;
  worktree_base_branch: string | null;
  branch: string | null;
  worktree_on_status: string | null;
  archived_at: string | null;
  status_entered_at: string | null;
  client_key: string | null;
  created_at: string;
  updated_at: string;
}

export interface IssueAssignmentsTable {
  id: string;
  org_id: string;
  issue_id: string;
  from_actor_id: string | null;
  to_actor_id: string | null;
  by_actor_id: string | null;
  reason: string;
  rule_id: string | null;
  escalation_event_id: string | null;
  note: string | null;
  created_at: string;
}

export interface IssueLabelsTable {
  id: string;
  org_id: string;
  title: string;
  color: string;
  created_at: string;
  updated_at: string;
}

export interface IssueCommentsTable {
  id: string;
  org_id: string;
  issue_id: string;
  author_type: string;
  author_agent_id: string | null;
  body: string;
  created_at: string;
  author_actor_id: string | null;
}

export interface IssueDependenciesTable {
  org_id: string;
  issue_id: string;
  depends_on_issue_id: string;
  type: string;
  created_at: string;
}

export interface IssueAttachmentsTable {
  id: string;
  org_id: string;
  issue_id: string;
  kind: string;
  name: string;
  media_type: string;
  kind_media: string;
  size_bytes: number;
  path: string | null;
  source_id: string | null;
  source_path: string | null;
  created_at: string;
}

export interface IssueScriptRunsTable {
  id: string;
  org_id: string;
  board_id: string;
  issue_id: string;
  rule_id: string | null;
  step: string;
  command: string;
  script_json: string;
  phase: string;
  comment: string;
  verdicts_json: string;
  requested_status: string;
  status: string;
  outcome: string | null;
  verdict: string | null;
  exit_code: number | null;
  duration_ms: number | null;
  summary: string | null;
  diagnostics_json: string | null;
  stdout_tail: string | null;
  stderr_tail: string | null;
  cwd: string | null;
  matched_rule_id: string | null;
  handled_at: string | null;
  idempotency_key: string;
  created_at: string;
  started_at: string | null;
  settled_at: string | null;
  updated_at: string;
}

export interface IssueExecutionsTable {
  id: string;
  org_id: string;
  issue_id: string;
  run_id: string | null;
  agent_id: string;
  worktree_id: string | null;
  correlation_id: string;
  lease_epoch: number;
  state: string;
  requested_status: string;
  rule_id: string | null;
  profile_id: string | null;
  outcome: string | null;
  verdict: string | null;
  stop_reason: string | null;
  settled_at: string | null;
  created_at: string;
  updated_at: string;
}
