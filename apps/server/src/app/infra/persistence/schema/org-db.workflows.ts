import type { Generated } from 'kysely';

export interface WorkflowDefinitionsTable {
  id: string;
  org_id: string;
  slug: string;
  name: string;
  description: Generated<string>;
  tags_json: Generated<string>;
  status: string;
  active_version_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}

export interface WorkflowVersionsTable {
  id: string;
  org_id: string;
  definition_id: string;
  version_number: number;
  status: string;
  spec_json: string;
  input_schema_json: Generated<string>;
  output_schema_json: Generated<string>;
  capabilities_json: Generated<string>;
  content_hash: string;
  change_note: string | null;
  published_at: string | null;
  published_by: string | null;
  created_at: string;
}

export interface WorkflowTemplatesTable {
  id: string;
  org_id: string;
  name: string;
  description: Generated<string>;
  tags_json: Generated<string>;
  spec_json: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface WorkflowRunsTable {
  id: string;
  org_id: string;
  definition_id: string;
  version_id: string;
  current_amendment_id: string | null;
  origin: string;
  origin_ref_json: Generated<string>;
  initiator_json: string | null;
  status: string;
  outcome: string | null;
  verdict: string | null;
  inputs_json: Generated<string>;
  outputs_json: string | null;
  budget_json: Generated<string>;
  usage_usd: Generated<number>;
  usage_tokens: Generated<number>;
  usage_steps: Generated<number>;
  usage_agent_calls: Generated<number>;
  usage_cache_read_tokens: Generated<number>;
  usage_cache_write_tokens: Generated<number>;
  parent_run_id: string | null;
  parent_step_path: string | null;
  idempotency_key: string | null;
  lease_owner: string | null;
  lease_expires_at: string | null;
  lease_epoch: Generated<number>;
  stop_reason: string | null;
  error_code: string | null;
  error_json: string | null;
  waiting_reason: string | null;
  created_at: string;
  started_at: string | null;
  settled_at: string | null;
  archived_at: string | null;
}

export interface WorkflowStepsTable {
  id: string;
  org_id: string;
  run_id: string;
  path_key: string;
  node_id: string;
  node_type: string;
  status: string;
  current_attempt: Generated<number>;
  input_hash: string;
  input_json: Generated<string>;
  output_json: string | null;
  artifact_refs_json: Generated<string>;
  error_json: string | null;
  started_at: string | null;
  settled_at: string | null;
  pending_idempotency_key: string | null;
}

export interface WorkflowStepAttemptsTable {
  id: string;
  org_id: string;
  step_id: string;
  attempt: number;
  status: string;
  error_json: string | null;
  stall_reason: string | null;
  child_run_id: string | null;
  child_thread_id: string | null;
  child_workflow_run_id: string | null;
  script_run_id: string | null;
  human_task_id: string | null;
  idempotency_key: string | null;
  cost_usd: Generated<number>;
  tokens: Generated<number>;
  cache_read_tokens: Generated<number>;
  cache_write_tokens: Generated<number>;
  started_at: string;
  settled_at: string | null;
  duration_ms: number | null;
}

export interface WorkflowRunAmendmentsTable {
  id: string;
  org_id: string;
  run_id: string;
  base_version_id: string;
  previous_amendment_id: string | null;
  derived_spec_json: string;
  patch_json: Generated<string>;
  created_by: string | null;
  reason: Generated<string>;
  created_at: string;
}

export interface WorkflowHumanTasksTable {
  id: string;
  org_id: string;
  run_id: string;
  step_id: string;
  path_key: string | null;
  kind: string;
  schema_json: string | null;
  payload_json: string;
  assignee_json: string | null;
  status: string;
  response_json: string | null;
  responded_by: string | null;
  deadline_at: string | null;
  created_at: string;
  answered_at: string | null;
}

export interface WorkflowArtifactsTable {
  id: string;
  org_id: string;
  run_id: string;
  step_id: string | null;
  path_key: string | null;
  name: string | null;
  storage_ref: string;
  bytes: number;
  content_type: string;
  retention: string;
  created_at: string;
}

export interface WorkflowEventsTable {
  id: string;
  org_id: string;
  run_id: string;
  seq: number;
  type: string;
  payload_json: Generated<string>;
  created_at: string;
}

export interface IssueWorkflowRunsTable {
  id: string;
  org_id: string;
  board_id: string;
  issue_id: string;
  rule_id: string | null;
  step: string;
  workflow_id: string;
  workflow_version_id: string;
  run_id: string;
  phase: string;
  requested_status: string;
  status: string;
  outcome: string | null;
  verdict: string | null;
  result_json: string | null;
  error: string | null;
  matched_rule_id: string | null;
  handled_at: string | null;
  idempotency_key: string;
  created_at: string;
  updated_at: string;
}

export interface WorkflowTables {
  workflow_definitions: WorkflowDefinitionsTable;
  workflow_versions: WorkflowVersionsTable;
  workflow_templates: WorkflowTemplatesTable;
  workflow_runs: WorkflowRunsTable;
  workflow_steps: WorkflowStepsTable;
  workflow_step_attempts: WorkflowStepAttemptsTable;
  workflow_run_amendments: WorkflowRunAmendmentsTable;
  workflow_human_tasks: WorkflowHumanTasksTable;
  workflow_artifacts: WorkflowArtifactsTable;
  workflow_events: WorkflowEventsTable;
  issue_workflow_runs: IssueWorkflowRunsTable;
}
