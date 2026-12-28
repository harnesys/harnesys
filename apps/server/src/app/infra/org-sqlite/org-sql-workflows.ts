export const CREATE_WORKFLOW_DEFINITIONS_SQL = `
CREATE TABLE IF NOT EXISTS workflow_definitions (
  id TEXT PRIMARY KEY NOT NULL,
  org_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL,
  active_version_id TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS workflow_definitions_org_slug_unique
  ON workflow_definitions(org_id, slug);
CREATE INDEX IF NOT EXISTS workflow_definitions_org_updated_idx
  ON workflow_definitions(org_id, updated_at);
`;

export const CREATE_WORKFLOW_VERSIONS_SQL = `
CREATE TABLE IF NOT EXISTS workflow_versions (
  id TEXT PRIMARY KEY NOT NULL,
  org_id TEXT NOT NULL,
  definition_id TEXT NOT NULL REFERENCES workflow_definitions(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  status TEXT NOT NULL,
  spec_json TEXT NOT NULL,
  input_schema_json TEXT NOT NULL DEFAULT '{}',
  output_schema_json TEXT NOT NULL DEFAULT '{}',
  capabilities_json TEXT NOT NULL DEFAULT '{}',
  content_hash TEXT NOT NULL,
  change_note TEXT,
  published_at TEXT,
  published_by TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS workflow_versions_definition_version_unique
  ON workflow_versions(definition_id, version_number);
CREATE INDEX IF NOT EXISTS workflow_versions_org_definition_idx
  ON workflow_versions(org_id, definition_id);
`;

export const CREATE_WORKFLOW_TEMPLATES_SQL = `
CREATE TABLE IF NOT EXISTS workflow_templates (
  id TEXT PRIMARY KEY NOT NULL,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  spec_json TEXT NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS workflow_templates_org_updated_idx
  ON workflow_templates(org_id, updated_at);
`;

export const CREATE_WORKFLOW_RUNS_SQL = `
CREATE TABLE IF NOT EXISTS workflow_runs (
  id TEXT PRIMARY KEY NOT NULL,
  org_id TEXT NOT NULL,
  definition_id TEXT NOT NULL,
  version_id TEXT NOT NULL,
  current_amendment_id TEXT,
  origin TEXT NOT NULL,
  origin_ref_json TEXT NOT NULL DEFAULT '{}',
  initiator_json TEXT,
  status TEXT NOT NULL,
  outcome TEXT,
  verdict TEXT,
  inputs_json TEXT NOT NULL DEFAULT '{}',
  outputs_json TEXT,
  budget_json TEXT NOT NULL DEFAULT '{}',
  usage_usd REAL NOT NULL DEFAULT 0,
  usage_tokens INTEGER NOT NULL DEFAULT 0,
  usage_steps INTEGER NOT NULL DEFAULT 0,
  usage_agent_calls INTEGER NOT NULL DEFAULT 0,
  usage_cache_read_tokens INTEGER NOT NULL DEFAULT 0,
  usage_cache_write_tokens INTEGER NOT NULL DEFAULT 0,
  parent_run_id TEXT,
  parent_step_path TEXT,
  idempotency_key TEXT,
  lease_owner TEXT,
  lease_expires_at TEXT,
  lease_epoch INTEGER NOT NULL DEFAULT 0,
  stop_reason TEXT,
  error_code TEXT,
  error_json TEXT,
  waiting_reason TEXT,
  created_at TEXT NOT NULL,
  started_at TEXT,
  settled_at TEXT,
  archived_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS workflow_runs_org_idempotency_key_unique
  ON workflow_runs(org_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS workflow_runs_org_status_idx
  ON workflow_runs(org_id, status);
CREATE INDEX IF NOT EXISTS workflow_runs_org_definition_idx
  ON workflow_runs(org_id, definition_id, created_at);
CREATE INDEX IF NOT EXISTS workflow_runs_org_created_idx
  ON workflow_runs(org_id, created_at);
CREATE INDEX IF NOT EXISTS workflow_runs_parent_idx
  ON workflow_runs(org_id, parent_run_id);
CREATE INDEX IF NOT EXISTS workflow_runs_lease_idx
  ON workflow_runs(org_id, status, lease_expires_at);
`;

export const CREATE_WORKFLOW_STEPS_SQL = `
CREATE TABLE IF NOT EXISTS workflow_steps (
  id TEXT PRIMARY KEY NOT NULL,
  org_id TEXT NOT NULL,
  run_id TEXT NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
  path_key TEXT NOT NULL,
  node_id TEXT NOT NULL,
  node_type TEXT NOT NULL,
  status TEXT NOT NULL,
  current_attempt INTEGER NOT NULL DEFAULT 0,
  input_hash TEXT NOT NULL,
  input_json TEXT NOT NULL DEFAULT '{}',
  output_json TEXT,
  artifact_refs_json TEXT NOT NULL DEFAULT '[]',
  error_json TEXT,
  started_at TEXT,
  settled_at TEXT,
  pending_idempotency_key TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS workflow_steps_run_path_unique
  ON workflow_steps(run_id, path_key);
CREATE INDEX IF NOT EXISTS workflow_steps_org_run_idx
  ON workflow_steps(org_id, run_id);
`;

export function migrateWorkflowStepsPendingIdempotencyColumn(
  exec: (sql: string) => void,
  all?: (sql: string) => Array<{ name?: string }>,
): void {
  if (!all) {
    return;
  }
  const columns = all('PRAGMA table_info(workflow_steps)');
  if (columns.length === 0) {
    return;
  }
  if (columns.some((column) => column.name === 'pending_idempotency_key')) {
    return;
  }
  exec('ALTER TABLE workflow_steps ADD COLUMN pending_idempotency_key TEXT');
}

export const CREATE_WORKFLOW_STEP_ATTEMPTS_SQL = `
CREATE TABLE IF NOT EXISTS workflow_step_attempts (
  id TEXT PRIMARY KEY NOT NULL,
  org_id TEXT NOT NULL,
  step_id TEXT NOT NULL REFERENCES workflow_steps(id) ON DELETE CASCADE,
  attempt INTEGER NOT NULL,
  status TEXT NOT NULL,
  error_json TEXT,
  stall_reason TEXT,
  child_run_id TEXT,
  child_thread_id TEXT,
  child_workflow_run_id TEXT,
  script_run_id TEXT,
  human_task_id TEXT,
  idempotency_key TEXT,
  cost_usd REAL NOT NULL DEFAULT 0,
  tokens INTEGER NOT NULL DEFAULT 0,
  cache_read_tokens INTEGER NOT NULL DEFAULT 0,
  cache_write_tokens INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL,
  settled_at TEXT,
  duration_ms INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS workflow_step_attempts_step_attempt_unique
  ON workflow_step_attempts(step_id, attempt);
CREATE INDEX IF NOT EXISTS workflow_step_attempts_org_step_idx
  ON workflow_step_attempts(org_id, step_id);
CREATE INDEX IF NOT EXISTS workflow_step_attempts_org_child_run_idx
  ON workflow_step_attempts(org_id, child_run_id) WHERE child_run_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS workflow_step_attempts_org_child_thread_idx
  ON workflow_step_attempts(org_id, child_thread_id) WHERE child_thread_id IS NOT NULL;
`;

export const CREATE_WORKFLOW_RUN_AMENDMENTS_SQL = `
CREATE TABLE IF NOT EXISTS workflow_run_amendments (
  id TEXT PRIMARY KEY NOT NULL,
  org_id TEXT NOT NULL,
  run_id TEXT NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
  base_version_id TEXT NOT NULL,
  previous_amendment_id TEXT,
  derived_spec_json TEXT NOT NULL,
  patch_json TEXT NOT NULL DEFAULT '[]',
  created_by TEXT,
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS workflow_run_amendments_org_run_idx
  ON workflow_run_amendments(org_id, run_id, created_at);
`;

export const CREATE_WORKFLOW_HUMAN_TASKS_SQL = `
CREATE TABLE IF NOT EXISTS workflow_human_tasks (
  id TEXT PRIMARY KEY NOT NULL,
  org_id TEXT NOT NULL,
  run_id TEXT NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
  step_id TEXT NOT NULL REFERENCES workflow_steps(id) ON DELETE CASCADE,
  path_key TEXT,
  kind TEXT NOT NULL,
  schema_json TEXT,
  payload_json TEXT NOT NULL,
  assignee_json TEXT,
  status TEXT NOT NULL,
  response_json TEXT,
  responded_by TEXT,
  deadline_at TEXT,
  created_at TEXT NOT NULL,
  answered_at TEXT
);
CREATE INDEX IF NOT EXISTS workflow_human_tasks_org_status_idx
  ON workflow_human_tasks(org_id, status);
CREATE INDEX IF NOT EXISTS workflow_human_tasks_run_step_idx
  ON workflow_human_tasks(run_id, step_id);
`;

export const CREATE_WORKFLOW_ARTIFACTS_SQL = `
CREATE TABLE IF NOT EXISTS workflow_artifacts (
  id TEXT PRIMARY KEY NOT NULL,
  org_id TEXT NOT NULL,
  run_id TEXT NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
  step_id TEXT REFERENCES workflow_steps(id) ON DELETE SET NULL,
  path_key TEXT,
  name TEXT,
  storage_ref TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  content_type TEXT NOT NULL,
  retention TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS workflow_artifacts_org_run_idx
  ON workflow_artifacts(org_id, run_id, created_at);
`;

export const CREATE_WORKFLOW_EVENTS_SQL = `
CREATE TABLE IF NOT EXISTS workflow_events (
  id TEXT PRIMARY KEY NOT NULL,
  org_id TEXT NOT NULL,
  run_id TEXT NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  type TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS workflow_events_run_seq_unique
  ON workflow_events(run_id, seq);
`;

export const CREATE_ISSUE_WORKFLOW_RUNS_SQL = `
CREATE TABLE IF NOT EXISTS issue_workflow_runs (
  id TEXT PRIMARY KEY NOT NULL,
  org_id TEXT NOT NULL,
  board_id TEXT NOT NULL,
  issue_id TEXT NOT NULL,
  rule_id TEXT,
  step TEXT NOT NULL,
  workflow_id TEXT NOT NULL,
  workflow_version_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  phase TEXT NOT NULL,
  requested_status TEXT NOT NULL,
  status TEXT NOT NULL,
  outcome TEXT,
  verdict TEXT,
  result_json TEXT,
  error TEXT,
  matched_rule_id TEXT,
  handled_at TEXT,
  idempotency_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS issue_workflow_runs_org_idempotency_key_unique
  ON issue_workflow_runs(org_id, idempotency_key);
CREATE UNIQUE INDEX IF NOT EXISTS issue_workflow_runs_active_step_unique
  ON issue_workflow_runs(org_id, issue_id, step) WHERE status = 'running';
CREATE INDEX IF NOT EXISTS issue_workflow_runs_issue_idx
  ON issue_workflow_runs(org_id, issue_id, created_at);
CREATE INDEX IF NOT EXISTS issue_workflow_runs_workflow_idx
  ON issue_workflow_runs(org_id, workflow_id);
CREATE INDEX IF NOT EXISTS issue_workflow_runs_unhandled_idx
  ON issue_workflow_runs(org_id, status, handled_at, created_at);
`;

export const CREATE_WORKFLOWS_SQL = [
  CREATE_WORKFLOW_DEFINITIONS_SQL,
  CREATE_WORKFLOW_VERSIONS_SQL,
  CREATE_WORKFLOW_TEMPLATES_SQL,
  CREATE_WORKFLOW_RUNS_SQL,
  CREATE_WORKFLOW_STEPS_SQL,
  CREATE_WORKFLOW_STEP_ATTEMPTS_SQL,
  CREATE_WORKFLOW_RUN_AMENDMENTS_SQL,
  CREATE_WORKFLOW_HUMAN_TASKS_SQL,
  CREATE_WORKFLOW_ARTIFACTS_SQL,
  CREATE_WORKFLOW_EVENTS_SQL,
  CREATE_ISSUE_WORKFLOW_RUNS_SQL,
].join('\n');
