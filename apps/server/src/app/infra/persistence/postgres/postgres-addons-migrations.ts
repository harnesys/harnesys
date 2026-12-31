import type { PostgresMigration } from './postgres-migration-runner.ts';

const ORG_ADDONS_ORG_MIGRATION: PostgresMigration = {
  version: '0027_addons_org',
  statements: [
    `CREATE TABLE IF NOT EXISTS org_addons (
  org_id text NOT NULL,
  addon_id text NOT NULL,
  version text NOT NULL,
  enabled integer NOT NULL DEFAULT 0,
  grants_json text NOT NULL DEFAULT '[]',
  grants_digest text NOT NULL DEFAULT '',
  config_json text NOT NULL DEFAULT '{}',
  health text NOT NULL DEFAULT 'stopped',
  last_error text,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, addon_id),
  CONSTRAINT org_addons_health_check
    CHECK (health IN ('stopped', 'running', 'failed', 'quarantined'))
)`,
    `CREATE TABLE IF NOT EXISTS addon_config (
  org_id text NOT NULL,
  addon_id text NOT NULL,
  values_json text NOT NULL DEFAULT '{}',
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, addon_id)
)`,
    `CREATE TABLE IF NOT EXISTS addon_bindings (
  org_id text NOT NULL,
  addon_id text NOT NULL,
  connection_id text NOT NULL,
  account_id text NOT NULL,
  created_at text NOT NULL,
  PRIMARY KEY (org_id, addon_id, connection_id, account_id)
)`,
    `CREATE INDEX IF NOT EXISTS addon_bindings_account
  ON addon_bindings (org_id, account_id)`,
    `CREATE TABLE IF NOT EXISTS addon_job_state (
  org_id text NOT NULL,
  addon_id text NOT NULL,
  job_id text NOT NULL,
  next_run_at bigint,
  last_run_at bigint,
  last_status text,
  enabled integer NOT NULL DEFAULT 1,
  PRIMARY KEY (org_id, addon_id, job_id)
)`,
  ],
};

const ORG_ADDON_TRIGGERS_MIGRATION: PostgresMigration = {
  version: '0028_addon_triggers',
  statements: [
    `CREATE TABLE IF NOT EXISTS addon_trigger_instances (
  id text NOT NULL,
  org_id text NOT NULL,
  addon_id text NOT NULL,
  trigger_id text NOT NULL,
  label text NOT NULL,
  config_json text NOT NULL DEFAULT '{}',
  instructions text NOT NULL DEFAULT '',
  target_json text NOT NULL DEFAULT '{}',
  enabled integer NOT NULL DEFAULT 1,
  client_key text,
  created_by_user_id text,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE INDEX IF NOT EXISTS addon_trigger_instances_addon
  ON addon_trigger_instances (org_id, addon_id)`,
    `CREATE TABLE IF NOT EXISTS addon_trigger_fires (
  org_id text NOT NULL,
  instance_id text NOT NULL,
  run_key text NOT NULL,
  fired_at bigint NOT NULL,
  outcome text,
  reason text,
  run_id text,
  title text,
  summary text,
  PRIMARY KEY (org_id, instance_id, run_key)
)`,
    `CREATE TABLE IF NOT EXISTS addon_trigger_script_runs (
  id text NOT NULL,
  org_id text NOT NULL,
  instance_id text NOT NULL,
  addon_id text NOT NULL,
  stage text NOT NULL,
  run_id text,
  status text NOT NULL,
  exit_code integer,
  duration_ms integer NOT NULL DEFAULT 0,
  cwd text NOT NULL DEFAULT '',
  gate_verdict text,
  summary text,
  stdout_tail text NOT NULL DEFAULT '',
  stderr_tail text NOT NULL DEFAULT '',
  created_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE INDEX IF NOT EXISTS addon_trigger_script_runs_instance
  ON addon_trigger_script_runs (org_id, instance_id, created_at)`,
    `CREATE TABLE IF NOT EXISTS addon_trigger_pending_posts (
  run_id text NOT NULL,
  org_id text NOT NULL,
  instance_id text NOT NULL,
  addon_id text NOT NULL,
  cwd text NOT NULL,
  post_json text NOT NULL,
  context_json text NOT NULL DEFAULT '{}',
  created_at text NOT NULL,
  PRIMARY KEY (org_id, run_id)
)`,
    `CREATE INDEX IF NOT EXISTS addon_trigger_pending_posts_instance
  ON addon_trigger_pending_posts (org_id, instance_id)`,
    `CREATE TABLE IF NOT EXISTS addon_trigger_deferred_posts (
  item_id text NOT NULL,
  org_id text NOT NULL,
  input_json text NOT NULL,
  created_at text NOT NULL,
  PRIMARY KEY (org_id, item_id)
)`,
  ],
};

const ORG_ADDON_TRANSPORT_MIGRATION: PostgresMigration = {
  version: '0029_addon_transport',
  statements: [
    `CREATE TABLE IF NOT EXISTS addon_transport_bindings (
  org_id text NOT NULL,
  addon_id text NOT NULL,
  provider text NOT NULL,
  external_chat_id text NOT NULL,
  thread_id text NOT NULL,
  created_at text NOT NULL,
  PRIMARY KEY (org_id, addon_id, provider, external_chat_id)
)`,
    `CREATE TABLE IF NOT EXISTS addon_transport_sessions (
  org_id text NOT NULL,
  addon_id text NOT NULL,
  provider text NOT NULL,
  external_chat_id text NOT NULL,
  thread_id text NOT NULL,
  run_id text NOT NULL,
  draft text NOT NULL DEFAULT '',
  last_seq integer NOT NULL DEFAULT 0,
  message_id text,
  status text NOT NULL DEFAULT 'streaming',
  ask_id text,
  ask_options_json text,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, thread_id, run_id, addon_id),
  CONSTRAINT addon_transport_sessions_status_check
    CHECK (status IN ('streaming', 'parked', 'closed'))
)`,
    `CREATE INDEX IF NOT EXISTS addon_transport_sessions_open
  ON addon_transport_sessions (status, updated_at)`,
    `CREATE INDEX IF NOT EXISTS addon_transport_sessions_chat
  ON addon_transport_sessions (org_id, addon_id, external_chat_id)`,
    `CREATE TABLE IF NOT EXISTS addon_transport_outbound (
  org_id text NOT NULL,
  addon_id text NOT NULL,
  message_id text NOT NULL,
  created_at text NOT NULL,
  PRIMARY KEY (org_id, addon_id, message_id)
)`,
    `CREATE TABLE IF NOT EXISTS addon_worker_leases (
  org_id text NOT NULL,
  addon_id text NOT NULL,
  worker_id text NOT NULL,
  holder_id text NOT NULL,
  epoch integer NOT NULL DEFAULT 1,
  expires_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, addon_id, worker_id)
)`,
  ],
};

const ORG_ADDON_TRIGGER_CLIENT_KEY_MIGRATION: PostgresMigration = {
  version: '0059_addon_trigger_client_key',
  statements: [
    `ALTER TABLE addon_trigger_instances ADD COLUMN IF NOT EXISTS client_key text`,
    `CREATE UNIQUE INDEX IF NOT EXISTS addon_trigger_instances_client_key
  ON addon_trigger_instances (org_id, client_key) WHERE client_key IS NOT NULL`,
  ],
};

const ORG_ADDON_TRIGGER_ONCE_ARCHIVE_MIGRATION: PostgresMigration = {
  version: '0060_addon_trigger_once_archive',
  statements: [
    `ALTER TABLE addon_trigger_instances ADD COLUMN IF NOT EXISTS once boolean NOT NULL DEFAULT false`,
    `ALTER TABLE addon_trigger_instances ADD COLUMN IF NOT EXISTS archived_at text`,
    `ALTER TABLE addon_trigger_instances ADD COLUMN IF NOT EXISTS archived_from_enabled boolean NOT NULL DEFAULT true`,
    `CREATE INDEX IF NOT EXISTS addon_trigger_instances_archived
  ON addon_trigger_instances (org_id, archived_at)`,
  ],
};

const ORG_ADDON_TRIGGER_FIRE_DETAILS_MIGRATION: PostgresMigration = {
  version: '0108_addon_trigger_fire_details',
  statements: [
    `ALTER TABLE addon_trigger_fires ADD COLUMN IF NOT EXISTS title text`,
    `ALTER TABLE addon_trigger_fires ADD COLUMN IF NOT EXISTS summary text`,
  ],
};

export const ORG_ADDONS_MIGRATIONS: readonly PostgresMigration[] = [
  ORG_ADDONS_ORG_MIGRATION,
  ORG_ADDON_TRIGGERS_MIGRATION,
  ORG_ADDON_TRANSPORT_MIGRATION,
  ORG_ADDON_TRIGGER_CLIENT_KEY_MIGRATION,
  ORG_ADDON_TRIGGER_ONCE_ARCHIVE_MIGRATION,
  ORG_ADDON_TRIGGER_FIRE_DETAILS_MIGRATION,
];
