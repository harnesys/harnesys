import type { PostgresMigration } from './postgres-migration-runner.ts';

const ORG_HOSTS_MIGRATION: PostgresMigration = {
  version: '0023_hosts',
  statements: [
    `CREATE TABLE IF NOT EXISTS host_connections (
  id text NOT NULL,
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  transport text NOT NULL,
  config_json text NOT NULL,
  host_keys_json text NOT NULL DEFAULT '[]',
  node_id text,
  fleet_json text,
  facts_json text,
  status_json text NOT NULL DEFAULT '{"state":"idle"}',
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS host_connections_org_name
  ON host_connections(org_id, name)`,
    `CREATE TABLE IF NOT EXISTS host_jobs (
  id text NOT NULL,
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  host_id text NOT NULL,
  kind text NOT NULL,
  state text NOT NULL,
  steps_json text NOT NULL DEFAULT '[]',
  log_text text NOT NULL DEFAULT '',
  seq integer NOT NULL DEFAULT 0,
  error text,
  started_at text NOT NULL,
  finished_at text,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE INDEX IF NOT EXISTS host_jobs_org_idx
  ON host_jobs(org_id, started_at)`,
    `CREATE INDEX IF NOT EXISTS host_jobs_host_idx
  ON host_jobs(org_id, host_id, started_at)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS host_jobs_org_host_running
  ON host_jobs(org_id, host_id) WHERE state = 'running'`,
  ],
};

const ORG_APPS_BROWSER_MIGRATION: PostgresMigration = {
  version: '0024_apps_browser',
  statements: [
    `CREATE TABLE IF NOT EXISTS apps (
  id text NOT NULL,
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  kind text NOT NULL,
  label text NOT NULL,
  status text NOT NULL DEFAULT 'configured'
    CHECK (status IN ('configured', 'invalid')),
  last_error text,
  values_json text NOT NULL DEFAULT '{}',
  secret_fields_json text NOT NULL DEFAULT '[]',
  metadata_json text NOT NULL DEFAULT '{}',
  verified_at bigint,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE INDEX IF NOT EXISTS apps_org_kind ON apps(org_id, kind)`,
    `CREATE TABLE IF NOT EXISTS app_accounts (
  id text NOT NULL,
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  app_id text,
  kind text NOT NULL,
  external_account_id text NOT NULL,
  partition text NOT NULL DEFAULT '',
  label text NOT NULL,
  status text NOT NULL DEFAULT 'connected'
    CHECK (status IN ('connected', 'expired', 'error')),
  last_error text,
  scopes_json text NOT NULL DEFAULT '[]',
  expires_at bigint,
  config_json text NOT NULL DEFAULT '{}',
  secret_fields_json text NOT NULL DEFAULT '[]',
  metadata_json text NOT NULL DEFAULT '{}',
  verified_at bigint,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id),
  FOREIGN KEY (org_id, app_id) REFERENCES apps(org_id, id) ON DELETE NO ACTION
)`,
    `CREATE INDEX IF NOT EXISTS app_accounts_org_kind ON app_accounts(org_id, kind)`,
    `CREATE INDEX IF NOT EXISTS app_accounts_org_app ON app_accounts(org_id, app_id)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS app_accounts_identity_unique
  ON app_accounts(org_id, kind, external_account_id, partition)`,
    `CREATE TABLE IF NOT EXISTS browser_credentials (
  id text NOT NULL,
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  name text NOT NULL,
  login_url text NOT NULL,
  username text NOT NULL,
  username_selector text NOT NULL,
  password_selector text NOT NULL,
  submit_selector text NOT NULL,
  pre_login_selector text,
  success_url_path_prefix text NOT NULL DEFAULT '/',
  success_cookie_name text,
  success_selector text,
  challenge_code_selector text,
  challenge_submit_selector text,
  egress_hosts text NOT NULL,
  status text NOT NULL DEFAULT 'unverified',
  failure_count integer NOT NULL DEFAULT 0,
  locked_until text,
  last_login_at text,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS browser_credentials_org_name
  ON browser_credentials(org_id, name)`,
    `CREATE TABLE IF NOT EXISTS browser_login_attempts (
  id text NOT NULL,
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  credential_id text NOT NULL,
  run_id text,
  thread_id text,
  status text NOT NULL DEFAULT 'waiting',
  expires_at text NOT NULL,
  created_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE INDEX IF NOT EXISTS browser_login_attempts_active_idx
  ON browser_login_attempts(org_id, credential_id, status, created_at)`,
  ],
};

const ORG_PLUGINS_MIGRATION: PostgresMigration = {
  version: '0025_plugins',
  statements: [
    `CREATE TABLE IF NOT EXISTS plugins (
  id text NOT NULL,
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  name text NOT NULL,
  source text NOT NULL,
  revision text NOT NULL,
  path text NOT NULL,
  data_path text NOT NULL,
  format text,
  grants text NOT NULL DEFAULT '{}',
  options text NOT NULL DEFAULT '{}',
  registry_id text,
  catalog_plugin_name text,
  installed_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS plugins_org_id_name_unique
  ON plugins(org_id, name)`,
    `CREATE TABLE IF NOT EXISTS plugin_approvals (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  plugin_name text NOT NULL,
  server_id text NOT NULL,
  approved_at text NOT NULL,
  PRIMARY KEY (org_id, plugin_name, server_id)
)`,
    `CREATE TABLE IF NOT EXISTS plugin_server_state (
  plugin_name text NOT NULL,
  server_id text NOT NULL,
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  disabled_at text NOT NULL,
  PRIMARY KEY (org_id, plugin_name, server_id),
  FOREIGN KEY (org_id, plugin_name) REFERENCES plugins(org_id, name) ON DELETE CASCADE
)`,
  ],
};

const ORG_DASHBOARDS_HOOKS_MIGRATION: PostgresMigration = {
  version: '0026_dashboards_hooks',
  statements: [
    `CREATE TABLE IF NOT EXISTS dashboards (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  id text NOT NULL,
  name text NOT NULL,
  color text,
  icon text,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE TABLE IF NOT EXISTS dashboard_widgets (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  id text NOT NULL,
  dashboard_id text NOT NULL,
  slot_json text NOT NULL DEFAULT '{}',
  doc_json text NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active')),
  created_by text,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE INDEX IF NOT EXISTS dashboard_widgets_org_dashboard_idx
  ON dashboard_widgets(org_id, dashboard_id)`,
    `CREATE TABLE IF NOT EXISTS dashboard_widget_state (
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  widget_id text NOT NULL,
  key text NOT NULL,
  value_json text NOT NULL DEFAULT 'null',
  updated_at text NOT NULL,
  PRIMARY KEY (org_id, widget_id, key)
)`,
    `CREATE TABLE IF NOT EXISTS hook_runs (
  id text NOT NULL,
  org_id text NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  agent_id text NOT NULL,
  hook_id text NOT NULL,
  event text NOT NULL,
  handler_type text NOT NULL,
  status text NOT NULL,
  duration_ms integer NOT NULL DEFAULT 0,
  summary text,
  error_code text,
  effects_json text NOT NULL DEFAULT '[]',
  run_id text,
  thread_id text,
  created_at text NOT NULL,
  PRIMARY KEY (org_id, id)
)`,
    `CREATE INDEX IF NOT EXISTS hook_runs_agent_created_idx
  ON hook_runs(org_id, agent_id, created_at)`,
  ],
};

export const ORG_SURFACE_MIGRATIONS: readonly PostgresMigration[] = [
  ORG_HOSTS_MIGRATION,
  ORG_APPS_BROWSER_MIGRATION,
  ORG_PLUGINS_MIGRATION,
  ORG_DASHBOARDS_HOOKS_MIGRATION,
];
