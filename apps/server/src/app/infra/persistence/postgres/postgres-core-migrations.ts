import { ORG_DROP_DELTA_EVENTS_MIGRATION } from './postgres-drop-deltas-migration.ts';
import type { PostgresMigration } from './postgres-migration-runner.ts';

const ORG_RUN_PATH_MIGRATION: PostgresMigration = {
  version: '0001_org_run_path',
  statements: [
    `CREATE TABLE IF NOT EXISTS threads (
  id text PRIMARY KEY,
  org_id text NOT NULL,
  title text NOT NULL,
  kind text NOT NULL DEFAULT 'chat',
  auto_reply_agent_id text,
  policy text NOT NULL DEFAULT '{"version":1}',
  last_thread_seq integer NOT NULL DEFAULT 0,
  conversation_count integer NOT NULL DEFAULT 0,
  parent_thread_id text REFERENCES threads(id) ON DELETE SET NULL,
  fork_at text,
  inherited_event_count text NOT NULL DEFAULT '0',
  metadata text NOT NULL DEFAULT '{}',
  issue_id text,
  run_profile_id text,
  run_directory text,
  workspace_ref text,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  last_read_at text NOT NULL,
  CONSTRAINT threads_kind_check CHECK (kind IN ('chat', 'group', 'schedule', 'webhook', 'issue'))
)`,
    'CREATE INDEX IF NOT EXISTS threads_org_idx ON threads(org_id)',
    'CREATE INDEX IF NOT EXISTS threads_issue_idx ON threads(issue_id)',
    `CREATE TABLE IF NOT EXISTS runs (
  run_id text PRIMARY KEY,
  org_id text NOT NULL,
  thread_id text NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  agent_id text,
  agent_name text NOT NULL,
  status text NOT NULL,
  interrupt_id text,
  wait_fire_at bigint,
  wake_key text,
  parent_run_id text,
  attempt integer NOT NULL DEFAULT 1,
  lease_instance_id text,
  lease_expires_at bigint,
  lease_epoch integer NOT NULL DEFAULT 0,
  last_seq integer NOT NULL DEFAULT 0,
  started_by_user_id text,
  via text NOT NULL DEFAULT 'direct',
  on_node_id text,
  environment text,
  purpose text,
  created_at text NOT NULL,
  updated_at text NOT NULL
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS runs_active_root_idx ON runs(org_id, thread_id)
  WHERE parent_run_id IS NULL AND status IN ('queued', 'running', 'needs_input', 'waiting')`,
    'CREATE INDEX IF NOT EXISTS runs_claim_idx ON runs(org_id, status, created_at)',
    'CREATE INDEX IF NOT EXISTS runs_ask_ttl_idx ON runs(org_id, status, updated_at)',
    'CREATE INDEX IF NOT EXISTS runs_wait_fire_idx ON runs(org_id, status, wait_fire_at)',
    'CREATE INDEX IF NOT EXISTS runs_wake_key_idx ON runs(org_id, status, wake_key)',
    'CREATE INDEX IF NOT EXISTS runs_thread_idx ON runs(org_id, thread_id)',
    'CREATE INDEX IF NOT EXISTS runs_parent_idx ON runs(org_id, parent_run_id, created_at)',
    `CREATE TABLE IF NOT EXISTS run_events (
  org_id text NOT NULL,
  thread_id text NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  thread_seq integer NOT NULL,
  run_id text REFERENCES runs(run_id) ON DELETE CASCADE,
  seq integer,
  type text NOT NULL,
  timestamp bigint NOT NULL,
  metadata text,
  client_event_id text,
  conversational integer NOT NULL DEFAULT 0,
  PRIMARY KEY (thread_id, thread_seq)
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS run_events_run_seq_idx ON run_events(run_id, seq)
  WHERE run_id IS NOT NULL AND seq IS NOT NULL`,
    `CREATE UNIQUE INDEX IF NOT EXISTS run_events_client_idx ON run_events(thread_id, client_event_id)
  WHERE conversational = 1 AND client_event_id IS NOT NULL`,
    `CREATE INDEX IF NOT EXISTS run_events_client_lookup_idx ON run_events(thread_id, client_event_id)
  WHERE client_event_id IS NOT NULL`,
    'CREATE INDEX IF NOT EXISTS run_events_conversation_idx ON run_events(thread_id, thread_seq) WHERE conversational = 1',
    'CREATE INDEX IF NOT EXISTS run_events_thread_run_idx ON run_events(thread_id, run_id, thread_seq)',
    `CREATE TABLE IF NOT EXISTS event_claims (
  run_id text PRIMARY KEY,
  org_id text NOT NULL,
  node_id text NOT NULL,
  lease_epoch integer NOT NULL DEFAULT 0,
  lease_until text NOT NULL,
  token text NOT NULL,
  done_at text
)`,
    'CREATE INDEX IF NOT EXISTS event_claims_node_idx ON event_claims(org_id, node_id, lease_until)',
    'CREATE INDEX IF NOT EXISTS event_claims_lease_idx ON event_claims(org_id, lease_until) WHERE done_at IS NULL',
  ],
};

const ORG_THREAD_AGENTS_MIGRATION: PostgresMigration = {
  version: '0002_thread_agents_source_materializations',
  statements: [
    `CREATE TABLE IF NOT EXISTS thread_agents (
  org_id text NOT NULL,
  thread_id text NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  agent_id text NOT NULL,
  created_at text NOT NULL,
  PRIMARY KEY (thread_id, agent_id)
)`,
    'CREATE INDEX IF NOT EXISTS thread_agents_agent_idx ON thread_agents(agent_id)',
    'CREATE INDEX IF NOT EXISTS thread_agents_org_idx ON thread_agents(org_id)',
    `CREATE TABLE IF NOT EXISTS source_materializations (
  org_id text NOT NULL,
  source_id text NOT NULL,
  host_id text NOT NULL,
  origin text NOT NULL,
  local_path text,
  state text NOT NULL,
  last_error text,
  revision integer NOT NULL DEFAULT 0,
  updated_at text NOT NULL,
  last_conflict_paths text NOT NULL DEFAULT '[]',
  refresh_required integer NOT NULL DEFAULT 0,
  PRIMARY KEY (org_id, source_id, host_id)
)`,
  ],
};

const ORG_THREAD_LOG_DELETIONS_MIGRATION: PostgresMigration = {
  version: '0003_thread_log_deletions',
  statements: [
    `CREATE TABLE IF NOT EXISTS thread_log_deletions (
  org_id text NOT NULL,
  thread_id text NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  from_thread_seq integer NOT NULL,
  to_thread_seq integer NOT NULL,
  deleted_at bigint NOT NULL,
  PRIMARY KEY (thread_id, from_thread_seq)
)`,
    'CREATE INDEX IF NOT EXISTS thread_log_deletions_thread_idx ON thread_log_deletions(org_id, thread_id)',
  ],
};

const ORG_THREAD_MESSAGE_QUEUE_MIGRATION: PostgresMigration = {
  version: '0004_thread_message_queue',
  statements: [
    `CREATE TABLE IF NOT EXISTS thread_message_queue (
  item_id text PRIMARY KEY,
  org_id text NOT NULL,
  thread_id text NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  thread_seq integer,
  target_agent_id text,
  text text,
  attachments text,
  origin text,
  client_event_id text,
  mode text,
  quote text,
  target_run_id text,
  queued_at text NOT NULL,
  delivered_at text,
  FOREIGN KEY (thread_id, thread_seq)
    REFERENCES run_events(thread_id, thread_seq) ON DELETE CASCADE
)`,
    `CREATE INDEX IF NOT EXISTS thread_message_queue_thread_idx
  ON thread_message_queue(org_id, thread_id, queued_at)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS thread_message_queue_target_idx
  ON thread_message_queue(org_id, thread_id, thread_seq, target_agent_id)
  WHERE thread_seq IS NOT NULL AND target_agent_id IS NOT NULL`,
  ],
};

const ORG_THREAD_PERIPHERALS_MIGRATION: PostgresMigration = {
  version: '0005_thread_peripherals',
  statements: [
    'DROP INDEX IF EXISTS thread_agents_agent_idx',
    'CREATE INDEX IF NOT EXISTS thread_agents_agent_idx ON thread_agents(org_id, agent_id)',
    `CREATE TABLE IF NOT EXISTS attachments (
  id text PRIMARY KEY,
  org_id text NOT NULL,
  thread_id text NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  name text NOT NULL,
  media_type text NOT NULL,
  kind text NOT NULL DEFAULT 'file',
  size_bytes integer NOT NULL DEFAULT 0,
  path text,
  created_at text NOT NULL
)`,
    'CREATE INDEX IF NOT EXISTS attachments_thread_idx ON attachments(org_id, thread_id)',
    `CREATE TABLE IF NOT EXISTS thread_plans (
  org_id text NOT NULL,
  thread_id text NOT NULL,
  snapshot_json text NOT NULL DEFAULT '{}',
  created_at text NOT NULL DEFAULT '',
  updated_at text NOT NULL
)`,
    'CREATE UNIQUE INDEX IF NOT EXISTS thread_plans_thread_idx ON thread_plans(thread_id)',
    'CREATE INDEX IF NOT EXISTS thread_plans_org_idx ON thread_plans(org_id)',
  ],
};

const ORG_THREAD_PARTICIPANTS_MIGRATION: PostgresMigration = {
  version: '0006_thread_participants',
  statements: [
    `CREATE TABLE IF NOT EXISTS thread_participants (
  id text PRIMARY KEY,
  org_id text NOT NULL,
  thread_id text NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  provider text NOT NULL,
  provider_user_id text NOT NULL,
  display_name text NOT NULL,
  username text,
  role text NOT NULL DEFAULT 'member',
  first_seen_at text NOT NULL,
  last_seen_at text,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  CONSTRAINT thread_participants_role_check CHECK (role IN ('member', 'blocked'))
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS thread_participants_identity_idx
  ON thread_participants(org_id, thread_id, provider, provider_user_id)`,
    'CREATE INDEX IF NOT EXISTS thread_participants_thread_idx ON thread_participants(org_id, thread_id)',
  ],
};

const ORG_SCOPED_KEYS_MIGRATION: PostgresMigration = {
  version: '0007_org_scoped_keys',
  statements: [
    'ALTER TABLE threads DROP CONSTRAINT IF EXISTS threads_parent_thread_id_fkey',
    'ALTER TABLE runs DROP CONSTRAINT IF EXISTS runs_thread_id_fkey',
    'ALTER TABLE run_events DROP CONSTRAINT IF EXISTS run_events_thread_id_fkey',
    'ALTER TABLE run_events DROP CONSTRAINT IF EXISTS run_events_run_id_fkey',
    'ALTER TABLE thread_agents DROP CONSTRAINT IF EXISTS thread_agents_thread_id_fkey',
    'ALTER TABLE thread_log_deletions DROP CONSTRAINT IF EXISTS thread_log_deletions_thread_id_fkey',
    'ALTER TABLE thread_message_queue DROP CONSTRAINT IF EXISTS thread_message_queue_thread_id_thread_seq_fkey',
    'ALTER TABLE thread_message_queue DROP CONSTRAINT IF EXISTS thread_message_queue_thread_id_fkey',
    'ALTER TABLE attachments DROP CONSTRAINT IF EXISTS attachments_thread_id_fkey',
    'ALTER TABLE thread_participants DROP CONSTRAINT IF EXISTS thread_participants_thread_id_fkey',
    'ALTER TABLE threads DROP CONSTRAINT IF EXISTS threads_pkey',
    'ALTER TABLE runs DROP CONSTRAINT IF EXISTS runs_pkey',
    'ALTER TABLE run_events DROP CONSTRAINT IF EXISTS run_events_pkey',
    'ALTER TABLE event_claims DROP CONSTRAINT IF EXISTS event_claims_pkey',
    'ALTER TABLE thread_agents DROP CONSTRAINT IF EXISTS thread_agents_pkey',
    'ALTER TABLE thread_log_deletions DROP CONSTRAINT IF EXISTS thread_log_deletions_pkey',
    'ALTER TABLE attachments DROP CONSTRAINT IF EXISTS attachments_pkey',
    'ALTER TABLE thread_participants DROP CONSTRAINT IF EXISTS thread_participants_pkey',
    'ALTER TABLE threads ADD CONSTRAINT threads_pkey PRIMARY KEY (org_id, id)',
    'ALTER TABLE runs ADD CONSTRAINT runs_pkey PRIMARY KEY (org_id, run_id)',
    `ALTER TABLE run_events ADD CONSTRAINT run_events_pkey
      PRIMARY KEY (org_id, thread_id, thread_seq)`,
    'ALTER TABLE event_claims ADD CONSTRAINT event_claims_pkey PRIMARY KEY (org_id, run_id)',
    `ALTER TABLE thread_agents ADD CONSTRAINT thread_agents_pkey
      PRIMARY KEY (org_id, thread_id, agent_id)`,
    `ALTER TABLE thread_log_deletions ADD CONSTRAINT thread_log_deletions_pkey
      PRIMARY KEY (org_id, thread_id, from_thread_seq)`,
    'ALTER TABLE attachments ADD CONSTRAINT attachments_pkey PRIMARY KEY (org_id, id)',
    'ALTER TABLE thread_participants ADD CONSTRAINT thread_participants_pkey PRIMARY KEY (org_id, id)',
    `ALTER TABLE threads ADD CONSTRAINT threads_parent_thread_id_fkey
      FOREIGN KEY (org_id, parent_thread_id) REFERENCES threads(org_id, id)
      ON DELETE SET NULL (parent_thread_id)`,
    `ALTER TABLE runs ADD CONSTRAINT runs_thread_id_fkey
      FOREIGN KEY (org_id, thread_id) REFERENCES threads(org_id, id) ON DELETE CASCADE`,
    `ALTER TABLE run_events ADD CONSTRAINT run_events_thread_id_fkey
      FOREIGN KEY (org_id, thread_id) REFERENCES threads(org_id, id) ON DELETE CASCADE`,
    `ALTER TABLE run_events ADD CONSTRAINT run_events_run_id_fkey
      FOREIGN KEY (org_id, run_id) REFERENCES runs(org_id, run_id) ON DELETE CASCADE`,
    `ALTER TABLE thread_agents ADD CONSTRAINT thread_agents_thread_id_fkey
      FOREIGN KEY (org_id, thread_id) REFERENCES threads(org_id, id) ON DELETE CASCADE`,
    `ALTER TABLE thread_log_deletions ADD CONSTRAINT thread_log_deletions_thread_id_fkey
      FOREIGN KEY (org_id, thread_id) REFERENCES threads(org_id, id) ON DELETE CASCADE`,
    `ALTER TABLE thread_message_queue ADD CONSTRAINT thread_message_queue_thread_id_fkey
      FOREIGN KEY (org_id, thread_id) REFERENCES threads(org_id, id) ON DELETE CASCADE`,
    `ALTER TABLE thread_message_queue ADD CONSTRAINT thread_message_queue_thread_id_thread_seq_fkey
      FOREIGN KEY (org_id, thread_id, thread_seq)
      REFERENCES run_events(org_id, thread_id, thread_seq) ON DELETE CASCADE`,
    `ALTER TABLE attachments ADD CONSTRAINT attachments_thread_id_fkey
      FOREIGN KEY (org_id, thread_id) REFERENCES threads(org_id, id) ON DELETE CASCADE`,
    `ALTER TABLE thread_participants ADD CONSTRAINT thread_participants_thread_id_fkey
      FOREIGN KEY (org_id, thread_id) REFERENCES threads(org_id, id) ON DELETE CASCADE`,
    'DROP INDEX IF EXISTS run_events_run_seq_idx',
    `CREATE UNIQUE INDEX run_events_run_seq_idx ON run_events(org_id, run_id, seq)
      WHERE run_id IS NOT NULL AND seq IS NOT NULL`,
    'DROP INDEX IF EXISTS run_events_client_idx',
    `CREATE UNIQUE INDEX run_events_client_idx ON run_events(org_id, thread_id, client_event_id)
      WHERE conversational = 1 AND client_event_id IS NOT NULL`,
    'DROP INDEX IF EXISTS run_events_client_lookup_idx',
    `CREATE INDEX run_events_client_lookup_idx ON run_events(org_id, thread_id, client_event_id)
      WHERE client_event_id IS NOT NULL`,
    'DROP INDEX IF EXISTS run_events_conversation_idx',
    `CREATE INDEX run_events_conversation_idx ON run_events(org_id, thread_id, thread_seq)
      WHERE conversational = 1`,
    'DROP INDEX IF EXISTS run_events_thread_run_idx',
    `CREATE INDEX run_events_thread_run_idx ON run_events(org_id, thread_id, run_id, thread_seq)`,
    'DROP INDEX IF EXISTS thread_plans_thread_idx',
    `CREATE UNIQUE INDEX thread_plans_thread_idx ON thread_plans(org_id, thread_id)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS thread_message_queue_client_idx
      ON thread_message_queue(org_id, thread_id, client_event_id)
      WHERE client_event_id IS NOT NULL`,
  ],
};

const ORG_SECRETS_MIGRATION: PostgresMigration = {
  version: '0008_secrets',
  statements: [
    `CREATE TABLE IF NOT EXISTS secrets (
  org_id text NOT NULL,
  key text NOT NULL,
  ciphertext bytea NOT NULL,
  iv bytea NOT NULL,
  tag bytea NOT NULL,
  key_version integer NOT NULL DEFAULT 1,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, key)
)`,
  ],
};

const ORG_USAGE_MIGRATION: PostgresMigration = {
  version: '0009_usage',
  statements: [
    `CREATE TABLE IF NOT EXISTS usage (
  id text NOT NULL,
  org_id text NOT NULL,
  ts text NOT NULL,
  project_id text,
  agent_id text,
  run_id text NOT NULL,
  model text NOT NULL,
  model_id text,
  input_tokens integer NOT NULL,
  output_tokens integer NOT NULL,
  cache_read_tokens integer,
  cache_write_tokens integer,
  reasoning_tokens integer,
  images integer,
  cost_usd double precision NOT NULL DEFAULT 0,
  pricing_source text NOT NULL DEFAULT 'none',
  PRIMARY KEY (org_id, id)
)`,
    'CREATE INDEX IF NOT EXISTS usage_org_ts_idx ON usage(org_id, ts)',
    'CREATE INDEX IF NOT EXISTS usage_org_agent_ts_idx ON usage(org_id, agent_id, ts)',
    'CREATE INDEX IF NOT EXISTS usage_org_project_idx ON usage(org_id, project_id)',
    'CREATE INDEX IF NOT EXISTS usage_org_run_idx ON usage(org_id, run_id)',
    `CREATE TABLE IF NOT EXISTS budget_marks (
  org_id text NOT NULL,
  entity_id text NOT NULL,
  scope text NOT NULL,
  percent integer NOT NULL,
  marked_at text NOT NULL
)`,
    `CREATE INDEX IF NOT EXISTS budget_marks_org_entity_idx
  ON budget_marks(org_id, entity_id, scope, percent)`,
    `CREATE TABLE IF NOT EXISTS price_overrides (
  org_id text NOT NULL,
  model_id text NOT NULL,
  input_per_1m double precision NOT NULL,
  output_per_1m double precision NOT NULL,
  PRIMARY KEY (org_id, model_id)
)`,
  ],
};

const ORG_NOTIFICATIONS_MIGRATION: PostgresMigration = {
  version: '0010_notifications',
  statements: [
    `CREATE TABLE IF NOT EXISTS notifications (
  id text NOT NULL,
  org_id text NOT NULL,
  channel text NOT NULL,
  title text NOT NULL,
  text text NOT NULL,
  fields_json text NOT NULL DEFAULT '[]',
  read_at text,
  created_at text NOT NULL,
  source_instance_id text,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE INDEX IF NOT EXISTS notifications_org_idx
  ON notifications(org_id, created_at)`,
  ],
};

const ORG_TICKET_KEYS_MIGRATION: PostgresMigration = {
  version: '0011_org_ticket_keys',
  statements: [
    `CREATE TABLE IF NOT EXISTS org_ticket_keys (
  org_id text PRIMARY KEY,
  key text NOT NULL,
  created_at text NOT NULL,
  rotated_at text
)`,
  ],
};

const ORG_REGISTRY_MIGRATION: PostgresMigration = {
  version: '0013_orgs_nodes',
  statements: [
    `CREATE TABLE IF NOT EXISTS orgs (
  id text PRIMARY KEY,
  name text NOT NULL,
  created_at text NOT NULL,
  updated_at text NOT NULL
)`,
    `CREATE TABLE IF NOT EXISTS nodes (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  id text NOT NULL,
  name text NOT NULL,
  role text NOT NULL,
  token_hash text,
  last_seen_at text,
  status text NOT NULL DEFAULT 'offline',
  enrolled_at text NOT NULL,
  disk_free_bytes integer,
  disk_total_bytes integer,
  docker_available boolean,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS nodes_org_name_unique ON nodes(org_id, name)`,
  ],
};

const ORG_SOURCES_MIGRATION: PostgresMigration = {
  version: '0014_sources_worktrees_permissions',
  statements: [
    `CREATE TABLE IF NOT EXISTS sources (
  id text NOT NULL,
  org_id text NOT NULL,
  name text NOT NULL,
  description text,
  distribution_json text NOT NULL,
  ui_visibility text NOT NULL DEFAULT 'org',
  managed integer NOT NULL DEFAULT 0,
  lsp_json text,
  vcs_json text,
  availability_json text NOT NULL DEFAULT '[]',
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS sources_managed_unique
  ON sources(org_id) WHERE managed = 1`,
    `CREATE TABLE IF NOT EXISTS source_materialization_projections (
  org_id text NOT NULL,
  source_id text NOT NULL,
  host_id text NOT NULL,
  state text NOT NULL,
  revision integer NOT NULL,
  last_confirmed_at text NOT NULL,
  last_error_code text,
  last_conflict_paths text NOT NULL DEFAULT '[]',
  refresh_required integer NOT NULL DEFAULT 0,
  PRIMARY KEY (org_id, source_id, host_id)
)`,
    `DELETE FROM source_materialization_projections p
  WHERE NOT EXISTS (
    SELECT 1 FROM sources s WHERE s.org_id = p.org_id AND s.id = p.source_id
  )`,
    `DELETE FROM source_materializations m
  WHERE NOT EXISTS (
    SELECT 1 FROM sources s WHERE s.org_id = m.org_id AND s.id = m.source_id
  )`,
    'ALTER TABLE source_materializations DROP CONSTRAINT IF EXISTS source_materializations_source_fkey',
    `ALTER TABLE source_materializations ADD CONSTRAINT source_materializations_source_fkey
  FOREIGN KEY (org_id, source_id) REFERENCES sources(org_id, id)
  ON DELETE CASCADE NOT VALID`,
    'ALTER TABLE source_materializations VALIDATE CONSTRAINT source_materializations_source_fkey',
    `CREATE TABLE IF NOT EXISTS repository_worktrees (
  id text NOT NULL,
  org_id text NOT NULL,
  source_id text NOT NULL,
  host_id text NOT NULL,
  branch text NOT NULL,
  base_commit text,
  state text NOT NULL,
  active_run_id text,
  operation_id text NOT NULL,
  issue_id text,
  last_error_code text,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS repository_worktrees_org_operation_unique
  ON repository_worktrees(org_id, operation_id)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS repository_worktrees_active_branch_unique
  ON repository_worktrees(org_id, source_id, host_id, branch)
  WHERE state IN ('creating', 'ready', 'removing')`,
    `CREATE INDEX IF NOT EXISTS repository_worktrees_source_idx
  ON repository_worktrees(org_id, source_id, host_id)`,
    `CREATE TABLE IF NOT EXISTS permission_rules (
  id text NOT NULL,
  org_id text NOT NULL,
  agent_id text,
  host_id text,
  kind text NOT NULL CHECK (kind IN ('fs-path', 'shell-cmd', 'op')),
  pattern text NOT NULL,
  action text CHECK (action IN ('read', 'edit')),
  effect text NOT NULL CHECK (effect IN ('allow', 'deny')),
  decided_by text,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE INDEX IF NOT EXISTS permission_rules_org_kind_idx
  ON permission_rules(org_id, kind)`,
    `CREATE INDEX IF NOT EXISTS permission_rules_org_agent_idx
  ON permission_rules(org_id, agent_id)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS permission_rules_identity_idx
  ON permission_rules(org_id, kind, pattern, COALESCE(agent_id, ''), COALESCE(action, ''), effect, COALESCE(host_id, ''))`,
  ],
};

const ORG_PLANS_APPROVALS_MODE_PRESETS_MIGRATION: PostgresMigration = {
  version: '0016_plans_approvals_mode_presets',
  statements: [
    `CREATE TABLE IF NOT EXISTS approvals (
  id text NOT NULL,
  org_id text NOT NULL,
  run_id text NOT NULL,
  agent_id text NOT NULL,
  thread_id text,
  interrupt_id text NOT NULL,
  kind text NOT NULL,
  question text NOT NULL,
  options text NOT NULL,
  context text NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'pending',
  decided_by text,
  decided_at text,
  decision_seq integer NOT NULL DEFAULT 0,
  resume_state text NOT NULL DEFAULT 'pending',
  created_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS approvals_run_interrupt
  ON approvals(org_id, run_id, interrupt_id)
  WHERE status <> 'superseded'`,
    'CREATE INDEX IF NOT EXISTS approvals_status ON approvals(org_id, status)',
    `CREATE TABLE IF NOT EXISTS mode_presets (
  org_id text NOT NULL,
  id text NOT NULL,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  instructions text NOT NULL DEFAULT '',
  skills_json text NOT NULL DEFAULT '[]',
  packs_json text NOT NULL DEFAULT '{}',
  disabled_tools_json text NOT NULL DEFAULT '[]',
  exposure_json text NOT NULL DEFAULT '{}',
  permissions_json text NOT NULL DEFAULT '{}',
  builtin integer NOT NULL DEFAULT 0,
  installed_by_default integer NOT NULL DEFAULT 0,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS mode_presets_org_id_name_unique
  ON mode_presets(org_id, name)`,
  ],
};

const ISSUES_BOARDS_MIGRATION: PostgresMigration = {
  version: '0015_issues_boards',
  statements: [
    `CREATE TABLE IF NOT EXISTS issue_boards (
  id text NOT NULL,
  org_id text NOT NULL,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  color text NOT NULL DEFAULT '#6366f1',
  icon text NOT NULL DEFAULT 'kanban-square',
  status text NOT NULL DEFAULT 'active',
  archived_at text,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id),
  CONSTRAINT issue_boards_status_check CHECK (status IN ('active', 'archived'))
)`,
    'CREATE INDEX IF NOT EXISTS issue_boards_org_idx ON issue_boards(org_id)',
    `CREATE TABLE IF NOT EXISTS board_statuses (
  id text NOT NULL,
  org_id text NOT NULL,
  board_id text NOT NULL,
  key text NOT NULL,
  label text NOT NULL,
  category text NOT NULL,
  "order" integer NOT NULL DEFAULT 0,
  color text,
  is_entry integer NOT NULL DEFAULT 0,
  PRIMARY KEY (org_id, id),
  CONSTRAINT board_statuses_category_check
    CHECK (category IN ('backlog', 'started', 'finished', 'cancelled')),
  CONSTRAINT board_statuses_board_id_fkey
    FOREIGN KEY (org_id, board_id) REFERENCES issue_boards(org_id, id) ON DELETE CASCADE
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS board_statuses_board_key_idx
  ON board_statuses(org_id, board_id, key)`,
    `CREATE INDEX IF NOT EXISTS board_statuses_board_order_idx
  ON board_statuses(org_id, board_id, "order")`,
    `CREATE TABLE IF NOT EXISTS board_rules (
  id text NOT NULL,
  org_id text NOT NULL,
  board_id text NOT NULL,
  name text,
  trigger_type text NOT NULL,
  trigger_payload text NOT NULL DEFAULT '{}',
  conditions text NOT NULL DEFAULT '[]',
  guards text NOT NULL DEFAULT '[]',
  actions text NOT NULL DEFAULT '[]',
  position integer NOT NULL DEFAULT 0,
  enabled integer NOT NULL DEFAULT 1,
  created_by_user_id text,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id),
  CONSTRAINT board_rules_board_id_fkey
    FOREIGN KEY (org_id, board_id) REFERENCES issue_boards(org_id, id) ON DELETE CASCADE
)`,
    `CREATE INDEX IF NOT EXISTS board_rules_board_idx
  ON board_rules(org_id, board_id, position)`,
    `CREATE TABLE IF NOT EXISTS issues (
  id text NOT NULL,
  org_id text NOT NULL,
  board_id text NOT NULL,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  status_key text NOT NULL,
  priority integer NOT NULL DEFAULT 3,
  type text NOT NULL DEFAULT 'task',
  assignee_agent_id text,
  labels text NOT NULL DEFAULT '[]',
  parent_issue_id text,
  due_date text,
  closed_at text,
  fire_trail text NOT NULL DEFAULT '[]',
  blocked_reason text,
  retry_at text,
  source_id text,
  workspace_subpath text,
  worktree_base_branch text,
  branch text,
  worktree_on_status text,
  archived_at text,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id),
  CONSTRAINT issues_priority_check CHECK (priority BETWEEN 1 AND 4),
  CONSTRAINT issues_type_check
    CHECK (type IN ('task', 'bug', 'research', 'feature', 'improvement', 'review')),
  CONSTRAINT issues_board_id_fkey
    FOREIGN KEY (org_id, board_id) REFERENCES issue_boards(org_id, id) ON DELETE CASCADE,
  CONSTRAINT issues_parent_issue_id_fkey
    FOREIGN KEY (org_id, parent_issue_id) REFERENCES issues(org_id, id) ON DELETE CASCADE
)`,
    `CREATE INDEX IF NOT EXISTS issues_org_idx ON issues(org_id, status_key)`,
    `CREATE INDEX IF NOT EXISTS issues_board_idx ON issues(org_id, board_id, status_key)`,
    'CREATE INDEX IF NOT EXISTS issues_assignee_idx ON issues(org_id, assignee_agent_id)',
    'CREATE INDEX IF NOT EXISTS issues_parent_idx ON issues(org_id, parent_issue_id)',
    `CREATE TABLE IF NOT EXISTS issue_labels (
  id text NOT NULL,
  org_id text NOT NULL,
  title text NOT NULL,
  color text NOT NULL DEFAULT '#6b7280',
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    'CREATE INDEX IF NOT EXISTS issue_labels_org_idx ON issue_labels(org_id)',
    'CREATE INDEX IF NOT EXISTS issue_labels_title_idx ON issue_labels(org_id, title)',
    `CREATE TABLE IF NOT EXISTS issue_comments (
  id text NOT NULL,
  org_id text NOT NULL,
  issue_id text NOT NULL,
  author_type text NOT NULL,
  author_agent_id text,
  body text NOT NULL,
  created_at text NOT NULL,
  PRIMARY KEY (org_id, id),
  CONSTRAINT issue_comments_author_type_check CHECK (author_type IN ('human', 'agent')),
  CONSTRAINT issue_comments_issue_id_fkey
    FOREIGN KEY (org_id, issue_id) REFERENCES issues(org_id, id) ON DELETE CASCADE
)`,
    `CREATE INDEX IF NOT EXISTS issue_comments_issue_idx
  ON issue_comments(org_id, issue_id, created_at)`,
    `CREATE TABLE IF NOT EXISTS issue_dependencies (
  org_id text NOT NULL,
  issue_id text NOT NULL,
  depends_on_issue_id text NOT NULL,
  type text NOT NULL DEFAULT 'blocks',
  created_at text NOT NULL,
  PRIMARY KEY (org_id, issue_id, depends_on_issue_id),
  CONSTRAINT issue_dependencies_self_check CHECK (issue_id <> depends_on_issue_id),
  CONSTRAINT issue_dependencies_type_check CHECK (type IN ('blocks', 'relates', 'duplicate')),
  CONSTRAINT issue_dependencies_issue_id_fkey
    FOREIGN KEY (org_id, issue_id) REFERENCES issues(org_id, id) ON DELETE CASCADE,
  CONSTRAINT issue_dependencies_depends_on_issue_id_fkey
    FOREIGN KEY (org_id, depends_on_issue_id) REFERENCES issues(org_id, id) ON DELETE CASCADE
)`,
    `CREATE INDEX IF NOT EXISTS issue_dependencies_issue_idx
  ON issue_dependencies(org_id, issue_id)`,
    `CREATE INDEX IF NOT EXISTS issue_dependencies_depends_on_idx
  ON issue_dependencies(org_id, depends_on_issue_id)`,
    `CREATE TABLE IF NOT EXISTS issue_attachments (
  id text NOT NULL,
  org_id text NOT NULL,
  issue_id text NOT NULL,
  kind text NOT NULL,
  name text NOT NULL,
  media_type text NOT NULL DEFAULT 'application/octet-stream',
  kind_media text NOT NULL DEFAULT 'file',
  size_bytes integer NOT NULL DEFAULT 0,
  path text,
  source_id text,
  source_path text,
  created_at text NOT NULL,
  PRIMARY KEY (org_id, id),
  CONSTRAINT issue_attachments_kind_check CHECK (kind IN ('file', 'source')),
  CONSTRAINT issue_attachments_kind_media_check
    CHECK (kind_media IN ('image', 'audio', 'video', 'file')),
  CONSTRAINT issue_attachments_issue_id_fkey
    FOREIGN KEY (org_id, issue_id) REFERENCES issues(org_id, id) ON DELETE CASCADE
)`,
    `CREATE INDEX IF NOT EXISTS issue_attachments_issue_idx
  ON issue_attachments(org_id, issue_id)`,
    `CREATE TABLE IF NOT EXISTS issue_executions (
  id text NOT NULL,
  org_id text NOT NULL,
  issue_id text NOT NULL,
  run_id text,
  agent_id text NOT NULL,
  worktree_id text,
  correlation_id text NOT NULL,
  lease_epoch integer NOT NULL DEFAULT 1,
  state text NOT NULL,
  requested_status text NOT NULL,
  rule_id text,
  profile_id text,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS issue_executions_active_issue_unique
  ON issue_executions(org_id, issue_id)
  WHERE state IN ('reserved', 'active', 'handoff')`,
    `CREATE UNIQUE INDEX IF NOT EXISTS issue_executions_org_correlation_unique
  ON issue_executions(org_id, correlation_id)
  WHERE state IN ('reserved', 'active', 'handoff')`,
    `CREATE INDEX IF NOT EXISTS issue_executions_run_idx
  ON issue_executions(org_id, run_id)`,
  ],
};

const ORG_AGENTS_DEPARTMENTS_MIGRATION: PostgresMigration = {
  version: '0017_agents_departments',
  statements: [
    `CREATE TABLE IF NOT EXISTS agents (
  org_id text NOT NULL,
  id text NOT NULL,
  name text NOT NULL,
  role text NOT NULL,
  instructions text NOT NULL,
  config text NOT NULL DEFAULT '{}',
  budget_usd_daily double precision,
  level text NOT NULL DEFAULT 'top',
  parent_id text,
  department_id text,
  placement text NOT NULL DEFAULT '{"prefer":"any"}',
  execution_profile_id text,
  status text NOT NULL DEFAULT 'active',
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS agents_org_id_name_unique ON agents(org_id, name)`,
    `CREATE TABLE IF NOT EXISTS departments (
  org_id text NOT NULL,
  id text NOT NULL,
  name text NOT NULL,
  parent_id text,
  lead_agent_id text,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS departments_org_id_name_unique ON departments(org_id, name)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS departments_id_unique ON departments(id)`,
    `ALTER TABLE thread_agents
  ADD CONSTRAINT thread_agents_agent_fk
  FOREIGN KEY (org_id, agent_id) REFERENCES agents(org_id, id) ON DELETE CASCADE NOT VALID`,
    `ALTER TABLE runs
  ADD CONSTRAINT runs_agent_fk
  FOREIGN KEY (org_id, agent_id) REFERENCES agents(org_id, id)
  ON DELETE SET NULL (agent_id) NOT VALID`,
    `ALTER TABLE threads
  ADD CONSTRAINT threads_auto_reply_agent_fk
  FOREIGN KEY (org_id, auto_reply_agent_id) REFERENCES agents(org_id, id)
  ON DELETE SET NULL (auto_reply_agent_id) NOT VALID`,
  ],
};

const ORG_LLM_PROVIDERS_MODELS_MIGRATION: PostgresMigration = {
  version: '0018_llm_providers_models',
  statements: [
    `CREATE TABLE IF NOT EXISTS llm_providers (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  id text NOT NULL,
  name text NOT NULL,
  driver text NOT NULL,
  api_url text,
  api_key text,
  headers text NOT NULL DEFAULT '{}',
  enabled boolean NOT NULL DEFAULT true,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS llm_providers_org_name_unique
  ON llm_providers(org_id, name)`,
    `CREATE TABLE IF NOT EXISTS llm_models (
  org_id text NOT NULL,
  id text NOT NULL,
  provider_id text NOT NULL,
  name text NOT NULL,
  kind text NOT NULL,
  metadata text NOT NULL DEFAULT '{}',
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id),
  FOREIGN KEY (org_id, provider_id)
    REFERENCES llm_providers(org_id, id) ON DELETE CASCADE
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS llm_models_org_provider_name_unique
  ON llm_models(org_id, provider_id, name)`,
    `CREATE INDEX IF NOT EXISTS llm_models_org_provider_idx
  ON llm_models(org_id, provider_id)`,
  ],
};
const ORG_EXECUTION_PROFILES_MIGRATION: PostgresMigration = {
  version: '0019_execution_profiles',
  statements: [
    `CREATE TABLE IF NOT EXISTS execution_profiles (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  id text NOT NULL,
  name text NOT NULL,
  system boolean NOT NULL DEFAULT false,
  normalized_name text NOT NULL,
  isolation text NOT NULL DEFAULT 'host',
  docker_image text,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS execution_profiles_org_normalized_name_unique
  ON execution_profiles(org_id, normalized_name)`,
    `CREATE TABLE IF NOT EXISTS execution_profile_nodes (
  org_id text NOT NULL,
  profile_id text NOT NULL,
  node_id text NOT NULL,
  created_at text NOT NULL,
  PRIMARY KEY (org_id, profile_id, node_id),
  FOREIGN KEY (org_id, profile_id)
    REFERENCES execution_profiles(org_id, id) ON DELETE CASCADE
)`,
    `CREATE INDEX IF NOT EXISTS execution_profile_nodes_org_node_idx
  ON execution_profile_nodes(org_id, node_id)`,
    `CREATE TABLE IF NOT EXISTS org_execution_settings (
  org_id text PRIMARY KEY REFERENCES orgs(id) ON DELETE CASCADE,
  default_profile_id text,
  updated_at text NOT NULL
)`,
  ],
};
const ORG_RUN_SNAPSHOTS_AUDIT_MIGRATION: PostgresMigration = {
  version: '0020_run_snapshots_org_audit',
  statements: [
    `CREATE TABLE IF NOT EXISTS run_snapshots (
  org_id text NOT NULL,
  run_id text NOT NULL,
  session_id text NOT NULL,
  snapshot text NOT NULL,
  status text NOT NULL,
  runtime_version text NOT NULL,
  updated_at bigint NOT NULL,
  PRIMARY KEY (org_id, run_id),
  FOREIGN KEY (org_id, run_id) REFERENCES runs(org_id, run_id) ON DELETE CASCADE
)`,
    `CREATE INDEX IF NOT EXISTS run_snapshots_org_session_idx
  ON run_snapshots(org_id, session_id)`,
    `CREATE TABLE IF NOT EXISTS org_audit (
  org_id text NOT NULL,
  id text NOT NULL,
  at text NOT NULL,
  actor_kind text NOT NULL,
  actor_id text NOT NULL,
  via_node_id text,
  action text NOT NULL,
  resource text NOT NULL,
  result text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE INDEX IF NOT EXISTS org_audit_org_at_idx ON org_audit(org_id, at)`,
    `CREATE INDEX IF NOT EXISTS org_audit_at_idx ON org_audit(at)`,
  ],
};

const ORG_MODEL_QUOTA_USAGE_MIGRATION: PostgresMigration = {
  version: '0021_model_quota_usage',
  statements: [
    `CREATE TABLE IF NOT EXISTS model_quota_windows (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  model_key text NOT NULL,
  bucket text NOT NULL,
  window_start bigint NOT NULL,
  requests integer NOT NULL DEFAULT 0,
  tokens bigint NOT NULL DEFAULT 0,
  reserved_requests integer NOT NULL DEFAULT 0,
  reserved_tokens bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (org_id, model_key, bucket)
)`,
    `CREATE TABLE IF NOT EXISTS model_quota_reservations (
  org_id text NOT NULL,
  reservation_id text NOT NULL,
  model_key text NOT NULL,
  est_tokens integer NOT NULL,
  buckets text NOT NULL DEFAULT '[]',
  created_at text NOT NULL,
  PRIMARY KEY (org_id, reservation_id)
)`,
    `CREATE INDEX IF NOT EXISTS model_quota_reservations_org_key_idx
  ON model_quota_reservations(org_id, model_key)`,
  ],
};

const ORG_RUNTIME_AUX_MIGRATION: PostgresMigration = {
  version: '0022_runtime_aux',
  statements: [
    `CREATE TABLE IF NOT EXISTS signals (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  key text NOT NULL,
  fired_at text NOT NULL,
  PRIMARY KEY (org_id, key)
)`,
    `CREATE TABLE IF NOT EXISTS compaction_requests (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  request_id text NOT NULL,
  thread_id text NOT NULL,
  target_run_id text NOT NULL,
  status text NOT NULL,
  outcome_json text,
  queued_at text NOT NULL,
  settled_at text,
  PRIMARY KEY (org_id, request_id),
  FOREIGN KEY (org_id, thread_id) REFERENCES threads(org_id, id) ON DELETE CASCADE
)`,
    `CREATE INDEX IF NOT EXISTS compaction_requests_org_thread_idx
  ON compaction_requests(org_id, thread_id, status)`,
    `CREATE INDEX IF NOT EXISTS compaction_requests_org_run_idx
  ON compaction_requests(org_id, target_run_id)`,
    `CREATE TABLE IF NOT EXISTS source_operation_grants (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  operation_id text NOT NULL,
  node_id text NOT NULL,
  source_id text NOT NULL,
  cred_ref text NOT NULL,
  expires_at text NOT NULL,
  consumed_at text,
  PRIMARY KEY (org_id, operation_id)
)`,
    `CREATE INDEX IF NOT EXISTS source_operation_grants_org_node
  ON source_operation_grants(org_id, node_id, expires_at)`,
    `CREATE TABLE IF NOT EXISTS source_write_leases (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  source_id text NOT NULL,
  run_id text NOT NULL,
  node_id text NOT NULL,
  lease_epoch integer NOT NULL DEFAULT 0,
  expires_at text NOT NULL,
  PRIMARY KEY (org_id, source_id)
)`,
    `CREATE TABLE IF NOT EXISTS org_config_revisions (
  org_id text PRIMARY KEY REFERENCES orgs(id) ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 0,
  content_hash text NOT NULL DEFAULT '',
  updated_at text NOT NULL
)`,
  ],
};

const ORG_RUN_THREAD_LOCATORS_MIGRATION: PostgresMigration = {
  version: '0056_run_thread_locators',
  statements: [
    'ALTER TABLE runs ADD COLUMN IF NOT EXISTS start_thread_seq integer NOT NULL DEFAULT 0',
    'ALTER TABLE runs ADD COLUMN IF NOT EXISTS end_thread_seq integer',
    'ALTER TABLE runs ADD COLUMN IF NOT EXISTS root_run_id text',
    `UPDATE runs r SET start_thread_seq = COALESCE(s.min_seq, 0)
  FROM (
    SELECT org_id, run_id, MIN(thread_seq) AS min_seq
    FROM run_events
    GROUP BY org_id, run_id
  ) s
  WHERE s.org_id = r.org_id AND s.run_id = r.run_id`,
    `UPDATE runs r SET end_thread_seq = CASE
    WHEN r.status IN ('completed', 'failed', 'cancelled', 'dead_lettered') THEN s.max_seq
    ELSE NULL
  END
  FROM (
    SELECT org_id, run_id, MAX(thread_seq) AS max_seq
    FROM run_events
    GROUP BY org_id, run_id
  ) s
  WHERE s.org_id = r.org_id AND s.run_id = r.run_id`,
    `WITH RECURSIVE chain(org_id, start_run_id, run_id, parent_run_id, path, depth) AS (
    SELECT org_id, run_id, run_id, parent_run_id, ARRAY[run_id], 0
    FROM runs
    UNION ALL
    SELECT c.org_id, c.start_run_id, r.run_id, r.parent_run_id, c.path || r.run_id, c.depth + 1
    FROM chain c
    JOIN runs r ON r.org_id = c.org_id AND r.run_id = c.parent_run_id
    WHERE NOT (r.run_id = ANY(c.path))
  ),
  roots AS (
    SELECT DISTINCT ON (org_id, start_run_id)
      org_id, start_run_id, run_id AS root
    FROM chain
    ORDER BY org_id, start_run_id, depth DESC
  ),
  cyclic AS (
    SELECT DISTINCT ON (c.org_id, c.start_run_id)
      c.org_id, c.start_run_id, p.run_id AS root
    FROM chain c
    JOIN runs p ON p.org_id = c.org_id AND p.run_id = c.parent_run_id
    WHERE p.run_id = ANY(c.path)
    ORDER BY c.org_id, c.start_run_id, c.depth DESC
  )
  UPDATE runs r
  SET root_run_id = COALESCE(cyc.root, roots.root)
  FROM roots
  LEFT JOIN cyclic cyc
    ON cyc.org_id = roots.org_id AND cyc.start_run_id = roots.start_run_id
  WHERE roots.org_id = r.org_id AND roots.start_run_id = r.run_id`,
    'CREATE INDEX IF NOT EXISTS runs_thread_start_seq_idx ON runs(org_id, thread_id, start_thread_seq)',
    'CREATE INDEX IF NOT EXISTS runs_root_run_idx ON runs(org_id, root_run_id)',
  ],
};

export const ORG_CORE_MIGRATIONS: readonly PostgresMigration[] = [
  ORG_RUN_PATH_MIGRATION,
  ORG_THREAD_AGENTS_MIGRATION,
  ORG_THREAD_LOG_DELETIONS_MIGRATION,
  ORG_THREAD_MESSAGE_QUEUE_MIGRATION,
  ORG_THREAD_PERIPHERALS_MIGRATION,
  ORG_THREAD_PARTICIPANTS_MIGRATION,
  ORG_SCOPED_KEYS_MIGRATION,
  ORG_SECRETS_MIGRATION,
  ORG_USAGE_MIGRATION,
  ORG_NOTIFICATIONS_MIGRATION,
  ORG_TICKET_KEYS_MIGRATION,
  ORG_REGISTRY_MIGRATION,
  ORG_SOURCES_MIGRATION,
  ISSUES_BOARDS_MIGRATION,
  ORG_PLANS_APPROVALS_MODE_PRESETS_MIGRATION,
  ORG_AGENTS_DEPARTMENTS_MIGRATION,
  ORG_LLM_PROVIDERS_MODELS_MIGRATION,
  ORG_EXECUTION_PROFILES_MIGRATION,
  ORG_RUN_SNAPSHOTS_AUDIT_MIGRATION,
  ORG_MODEL_QUOTA_USAGE_MIGRATION,
  ORG_RUNTIME_AUX_MIGRATION,
  ORG_RUN_THREAD_LOCATORS_MIGRATION,
  ORG_DROP_DELTA_EVENTS_MIGRATION,
];
