import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_WORKFLOWS_MIGRATION: PostgresMigration = {
  version: '0091_workflows',
  statements: [
    `CREATE TABLE IF NOT EXISTS workflow_definitions (
  id text PRIMARY KEY NOT NULL,
  org_id text NOT NULL,
  slug text NOT NULL,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  tags_json text NOT NULL DEFAULT '[]',
  status text NOT NULL,
  active_version_id text,
  created_by text,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  archived_at text
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS workflow_definitions_org_slug_unique
  ON workflow_definitions(org_id, slug)`,
    `CREATE INDEX IF NOT EXISTS workflow_definitions_org_updated_idx
  ON workflow_definitions(org_id, updated_at)`,
    `CREATE TABLE IF NOT EXISTS workflow_versions (
  id text PRIMARY KEY NOT NULL,
  org_id text NOT NULL,
  definition_id text NOT NULL REFERENCES workflow_definitions(id) ON DELETE CASCADE,
  version_number integer NOT NULL,
  status text NOT NULL,
  spec_json text NOT NULL,
  input_schema_json text NOT NULL DEFAULT '{}',
  output_schema_json text NOT NULL DEFAULT '{}',
  capabilities_json text NOT NULL DEFAULT '{}',
  content_hash text NOT NULL,
  change_note text,
  published_at text,
  published_by text,
  created_at text NOT NULL
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS workflow_versions_definition_version_unique
  ON workflow_versions(definition_id, version_number)`,
    `CREATE INDEX IF NOT EXISTS workflow_versions_org_definition_idx
  ON workflow_versions(org_id, definition_id)`,
    `CREATE TABLE IF NOT EXISTS workflow_templates (
  id text PRIMARY KEY NOT NULL,
  org_id text NOT NULL,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  tags_json text NOT NULL DEFAULT '[]',
  spec_json text NOT NULL,
  created_by text,
  created_at text NOT NULL,
  updated_at text NOT NULL
)`,
    `CREATE INDEX IF NOT EXISTS workflow_templates_org_updated_idx
  ON workflow_templates(org_id, updated_at)`,
    `CREATE TABLE IF NOT EXISTS workflow_runs (
  id text PRIMARY KEY NOT NULL,
  org_id text NOT NULL,
  definition_id text NOT NULL,
  version_id text NOT NULL,
  current_amendment_id text,
  origin text NOT NULL,
  origin_ref_json text NOT NULL DEFAULT '{}',
  initiator_json text,
  status text NOT NULL,
  outcome text,
  verdict text,
  inputs_json text NOT NULL DEFAULT '{}',
  outputs_json text,
  budget_json text NOT NULL DEFAULT '{}',
  usage_usd double precision NOT NULL DEFAULT 0,
  usage_tokens integer NOT NULL DEFAULT 0,
  usage_steps integer NOT NULL DEFAULT 0,
  usage_agent_calls integer NOT NULL DEFAULT 0,
  usage_cache_read_tokens integer NOT NULL DEFAULT 0,
  usage_cache_write_tokens integer NOT NULL DEFAULT 0,
  parent_run_id text,
  parent_step_path text,
  idempotency_key text,
  lease_owner text,
  lease_expires_at text,
  lease_epoch integer NOT NULL DEFAULT 0,
  stop_reason text,
  error_code text,
  error_json text,
  waiting_reason text,
  created_at text NOT NULL,
  started_at text,
  settled_at text,
  archived_at text
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS workflow_runs_org_idempotency_key_unique
  ON workflow_runs(org_id, idempotency_key) WHERE idempotency_key IS NOT NULL`,
    `CREATE INDEX IF NOT EXISTS workflow_runs_org_status_idx
  ON workflow_runs(org_id, status)`,
    `CREATE INDEX IF NOT EXISTS workflow_runs_org_definition_idx
  ON workflow_runs(org_id, definition_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS workflow_runs_org_created_idx
  ON workflow_runs(org_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS workflow_runs_parent_idx
  ON workflow_runs(org_id, parent_run_id)`,
    `CREATE INDEX IF NOT EXISTS workflow_runs_lease_idx
  ON workflow_runs(org_id, status, lease_expires_at)`,
    `CREATE TABLE IF NOT EXISTS workflow_steps (
  id text PRIMARY KEY NOT NULL,
  org_id text NOT NULL,
  run_id text NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
  path_key text NOT NULL,
  node_id text NOT NULL,
  node_type text NOT NULL,
  status text NOT NULL,
  current_attempt integer NOT NULL DEFAULT 0,
  input_hash text NOT NULL,
  input_json text NOT NULL DEFAULT '{}',
  output_json text,
  artifact_refs_json text NOT NULL DEFAULT '[]',
  error_json text,
  started_at text,
  settled_at text
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS workflow_steps_run_path_unique
  ON workflow_steps(run_id, path_key)`,
    `CREATE INDEX IF NOT EXISTS workflow_steps_org_run_idx
  ON workflow_steps(org_id, run_id)`,
    `CREATE TABLE IF NOT EXISTS workflow_step_attempts (
  id text PRIMARY KEY NOT NULL,
  org_id text NOT NULL,
  step_id text NOT NULL REFERENCES workflow_steps(id) ON DELETE CASCADE,
  attempt integer NOT NULL,
  status text NOT NULL,
  error_json text,
  stall_reason text,
  child_run_id text,
  child_thread_id text,
  child_workflow_run_id text,
  script_run_id text,
  human_task_id text,
  idempotency_key text,
  cost_usd double precision NOT NULL DEFAULT 0,
  tokens integer NOT NULL DEFAULT 0,
  cache_read_tokens integer NOT NULL DEFAULT 0,
  cache_write_tokens integer NOT NULL DEFAULT 0,
  started_at text NOT NULL,
  settled_at text,
  duration_ms integer
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS workflow_step_attempts_step_attempt_unique
  ON workflow_step_attempts(step_id, attempt)`,
    `CREATE INDEX IF NOT EXISTS workflow_step_attempts_org_step_idx
  ON workflow_step_attempts(org_id, step_id)`,
    `CREATE TABLE IF NOT EXISTS workflow_run_amendments (
  id text PRIMARY KEY NOT NULL,
  org_id text NOT NULL,
  run_id text NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
  base_version_id text NOT NULL,
  previous_amendment_id text,
  derived_spec_json text NOT NULL,
  patch_json text NOT NULL DEFAULT '[]',
  created_by text,
  reason text NOT NULL DEFAULT '',
  created_at text NOT NULL
)`,
    `CREATE INDEX IF NOT EXISTS workflow_run_amendments_org_run_idx
  ON workflow_run_amendments(org_id, run_id, created_at)`,
    `CREATE TABLE IF NOT EXISTS workflow_human_tasks (
  id text PRIMARY KEY NOT NULL,
  org_id text NOT NULL,
  run_id text NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
  step_id text NOT NULL REFERENCES workflow_steps(id) ON DELETE CASCADE,
  path_key text,
  kind text NOT NULL,
  schema_json text,
  payload_json text NOT NULL,
  assignee_json text,
  status text NOT NULL,
  response_json text,
  responded_by text,
  deadline_at text,
  created_at text NOT NULL,
  answered_at text
)`,
    `CREATE INDEX IF NOT EXISTS workflow_human_tasks_org_status_idx
  ON workflow_human_tasks(org_id, status)`,
    `CREATE INDEX IF NOT EXISTS workflow_human_tasks_run_step_idx
  ON workflow_human_tasks(run_id, step_id)`,
    `CREATE TABLE IF NOT EXISTS workflow_artifacts (
  id text PRIMARY KEY NOT NULL,
  org_id text NOT NULL,
  run_id text NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
  step_id text REFERENCES workflow_steps(id) ON DELETE SET NULL,
  path_key text,
  name text,
  storage_ref text NOT NULL,
  bytes integer NOT NULL,
  content_type text NOT NULL,
  retention text NOT NULL,
  created_at text NOT NULL
)`,
    `CREATE INDEX IF NOT EXISTS workflow_artifacts_org_run_idx
  ON workflow_artifacts(org_id, run_id, created_at)`,
    `CREATE TABLE IF NOT EXISTS workflow_events (
  id text PRIMARY KEY NOT NULL,
  org_id text NOT NULL,
  run_id text NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
  seq integer NOT NULL,
  type text NOT NULL,
  payload_json text NOT NULL DEFAULT '{}',
  created_at text NOT NULL
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS workflow_events_run_seq_unique
  ON workflow_events(run_id, seq)`,
    `CREATE TABLE IF NOT EXISTS issue_workflow_runs (
  id text PRIMARY KEY NOT NULL,
  org_id text NOT NULL,
  board_id text NOT NULL,
  issue_id text NOT NULL,
  rule_id text,
  step text NOT NULL,
  workflow_id text NOT NULL,
  workflow_version_id text NOT NULL,
  run_id text NOT NULL,
  phase text NOT NULL,
  requested_status text NOT NULL,
  status text NOT NULL,
  outcome text,
  verdict text,
  result_json text,
  error text,
  matched_rule_id text,
  handled_at text,
  idempotency_key text NOT NULL,
  created_at text NOT NULL,
  updated_at text NOT NULL
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS issue_workflow_runs_org_idempotency_key_unique
  ON issue_workflow_runs(org_id, idempotency_key)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS issue_workflow_runs_active_step_unique
  ON issue_workflow_runs(org_id, issue_id, step) WHERE status = 'running'`,
    `CREATE INDEX IF NOT EXISTS issue_workflow_runs_issue_idx
  ON issue_workflow_runs(org_id, issue_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS issue_workflow_runs_workflow_idx
  ON issue_workflow_runs(org_id, workflow_id)`,
    `CREATE INDEX IF NOT EXISTS issue_workflow_runs_unhandled_idx
  ON issue_workflow_runs(org_id, status, handled_at, created_at)`,
  ],
};
