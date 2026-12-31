export const CREATE_ORG_ADDONS_SQL = `
CREATE TABLE IF NOT EXISTS org_addons (
  org_id        TEXT NOT NULL,
  addon_id      TEXT NOT NULL,
  version       TEXT NOT NULL,
  enabled       INTEGER NOT NULL DEFAULT 0,
  grants_json   TEXT NOT NULL DEFAULT '[]',
  grants_digest TEXT NOT NULL DEFAULT '',
  config_json   TEXT NOT NULL DEFAULT '{}',
  health        TEXT NOT NULL DEFAULT 'stopped'
                CHECK (health IN ('stopped','running','failed','quarantined')),
  last_error    TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  PRIMARY KEY (org_id, addon_id)
);
`;

export const CREATE_ADDON_BINDINGS_SQL = `
CREATE TABLE IF NOT EXISTS addon_bindings (
  org_id        TEXT NOT NULL,
  addon_id      TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  account_id    TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  PRIMARY KEY (org_id, addon_id, connection_id, account_id)
);
CREATE INDEX IF NOT EXISTS addon_bindings_account ON addon_bindings (org_id, account_id);
`;

export const CREATE_ADDON_TRIGGER_INSTANCES_SQL = `
CREATE TABLE IF NOT EXISTS addon_trigger_instances (
  id                TEXT NOT NULL,
  org_id            TEXT NOT NULL,
  addon_id          TEXT NOT NULL,
  trigger_id        TEXT NOT NULL,
  label             TEXT NOT NULL,
  config_json       TEXT NOT NULL DEFAULT '{}',
  instructions      TEXT NOT NULL DEFAULT '',
  target_json       TEXT NOT NULL DEFAULT '{}',
  enabled           INTEGER NOT NULL DEFAULT 1,
  once              INTEGER NOT NULL DEFAULT 0,
  archived_at       TEXT,
  archived_from_enabled INTEGER NOT NULL DEFAULT 1,
  client_key        TEXT,
  created_by_user_id TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  PRIMARY KEY (org_id, id)
);
CREATE INDEX IF NOT EXISTS addon_trigger_instances_addon
  ON addon_trigger_instances (org_id, addon_id);
CREATE UNIQUE INDEX IF NOT EXISTS addon_trigger_instances_identity
  ON addon_trigger_instances (org_id, id);
`;

export const CREATE_ADDON_TRIGGER_FIRES_SQL = `
CREATE TABLE IF NOT EXISTS addon_trigger_fires (
  org_id      TEXT NOT NULL,
  instance_id TEXT NOT NULL,
  run_key     TEXT NOT NULL,
  fired_at    INTEGER NOT NULL,
  outcome     TEXT,
  reason      TEXT,
  run_id      TEXT,
  title       TEXT,
  summary     TEXT,
  PRIMARY KEY (org_id, instance_id, run_key)
);
`;

export const CREATE_ADDON_TRIGGER_SCRIPT_RUNS_SQL = `
CREATE TABLE IF NOT EXISTS addon_trigger_script_runs (
  id            TEXT NOT NULL,
  org_id        TEXT NOT NULL,
  instance_id   TEXT NOT NULL,
  addon_id      TEXT NOT NULL,
  stage         TEXT NOT NULL,
  run_id        TEXT,
  status        TEXT NOT NULL,
  exit_code     INTEGER,
  duration_ms   INTEGER NOT NULL DEFAULT 0,
  cwd           TEXT NOT NULL DEFAULT '',
  gate_verdict  TEXT,
  summary       TEXT,
  stdout_tail   TEXT NOT NULL DEFAULT '',
  stderr_tail   TEXT NOT NULL DEFAULT '',
  created_at    TEXT NOT NULL,
  PRIMARY KEY (org_id, id)
);
CREATE INDEX IF NOT EXISTS addon_trigger_script_runs_instance
  ON addon_trigger_script_runs (org_id, instance_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS addon_trigger_script_runs_identity
  ON addon_trigger_script_runs (org_id, id);
`;

export const CREATE_ADDON_TRIGGER_PENDING_POSTS_SQL = `
CREATE TABLE IF NOT EXISTS addon_trigger_pending_posts (
  run_id       TEXT NOT NULL,
  org_id       TEXT NOT NULL,
  instance_id  TEXT NOT NULL,
  addon_id     TEXT NOT NULL,
  cwd          TEXT NOT NULL,
  post_json    TEXT NOT NULL,
  context_json TEXT NOT NULL DEFAULT '{}',
  created_at   TEXT NOT NULL,
  PRIMARY KEY (org_id, run_id)
);
CREATE INDEX IF NOT EXISTS addon_trigger_pending_posts_instance
  ON addon_trigger_pending_posts (org_id, instance_id);
CREATE UNIQUE INDEX IF NOT EXISTS addon_trigger_pending_posts_identity
  ON addon_trigger_pending_posts (org_id, run_id);
`;

export const CREATE_ADDON_TRIGGER_DEFERRED_POSTS_SQL = `
CREATE TABLE IF NOT EXISTS addon_trigger_deferred_posts (
  item_id    TEXT NOT NULL,
  org_id     TEXT NOT NULL,
  input_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (org_id, item_id)
);
`;

export const CREATE_ADDON_JOB_STATE_SQL = `
CREATE TABLE IF NOT EXISTS addon_job_state (
  org_id      TEXT NOT NULL,
  addon_id    TEXT NOT NULL,
  job_id      TEXT NOT NULL,
  next_run_at INTEGER,
  last_run_at INTEGER,
  last_status TEXT,
  enabled     INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (org_id, addon_id, job_id)
);
`;

export const CREATE_ADDON_TRANSPORT_BINDINGS_SQL = `
CREATE TABLE IF NOT EXISTS addon_transport_bindings (
  org_id           TEXT NOT NULL,
  addon_id         TEXT NOT NULL,
  provider         TEXT NOT NULL,
  external_chat_id TEXT NOT NULL,
  thread_id        TEXT NOT NULL,
  created_at       TEXT NOT NULL,
  PRIMARY KEY (org_id, addon_id, provider, external_chat_id)
);
`;

export const CREATE_ADDON_TRANSPORT_SESSIONS_SQL = `
CREATE TABLE IF NOT EXISTS addon_transport_sessions (
  org_id           TEXT NOT NULL,
  addon_id         TEXT NOT NULL,
  provider         TEXT NOT NULL,
  external_chat_id TEXT NOT NULL,
  thread_id        TEXT NOT NULL,
  run_id           TEXT NOT NULL,
  draft            TEXT NOT NULL DEFAULT '',
  last_seq         INTEGER NOT NULL DEFAULT 0,
  message_id       TEXT,
  status           TEXT NOT NULL DEFAULT 'streaming'
                   CHECK(status IN ('streaming','parked','closed')),
  ask_id           TEXT,
  ask_options_json TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  PRIMARY KEY (org_id, thread_id, run_id, addon_id)
);
CREATE INDEX IF NOT EXISTS addon_transport_sessions_open
  ON addon_transport_sessions (status, updated_at);
CREATE INDEX IF NOT EXISTS addon_transport_sessions_chat
  ON addon_transport_sessions (org_id, addon_id, external_chat_id);
`;

export const CREATE_ADDON_TRANSPORT_OUTBOUND_SQL = `
CREATE TABLE IF NOT EXISTS addon_transport_outbound (
  org_id     TEXT NOT NULL,
  addon_id   TEXT NOT NULL,
  message_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (org_id, addon_id, message_id)
);
`;

export const CREATE_ADDON_WORKER_LEASES_SQL = `
CREATE TABLE IF NOT EXISTS addon_worker_leases (
  org_id     TEXT NOT NULL,
  addon_id   TEXT NOT NULL,
  worker_id  TEXT NOT NULL,
  holder_id  TEXT NOT NULL,
  epoch      INTEGER NOT NULL DEFAULT 1,
  expires_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (org_id, addon_id, worker_id)
);
`;

import type { ColumnInfo } from './org-sql-migrations.ts';

export function migrateTriggerInstructionsColumn(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
): void {
  const present = new Set(all('PRAGMA table_info(addon_trigger_instances)').map((col) => col.name));
  if (present.size === 0) {
    return;
  }
  if (!present.has('instructions')) {
    exec(`ALTER TABLE addon_trigger_instances ADD COLUMN instructions TEXT NOT NULL DEFAULT ''`);
  }
  if (!present.has('created_by_user_id')) {
    exec(`ALTER TABLE addon_trigger_instances ADD COLUMN created_by_user_id TEXT`);
  }
  if (!present.has('client_key')) {
    exec(`ALTER TABLE addon_trigger_instances ADD COLUMN client_key TEXT`);
  }
  if (!present.has('once')) {
    exec(`ALTER TABLE addon_trigger_instances ADD COLUMN once INTEGER NOT NULL DEFAULT 0`);
  }
  if (!present.has('archived_at')) {
    exec(`ALTER TABLE addon_trigger_instances ADD COLUMN archived_at TEXT`);
  }
  if (!present.has('archived_from_enabled')) {
    exec(
      `ALTER TABLE addon_trigger_instances ADD COLUMN archived_from_enabled INTEGER NOT NULL DEFAULT 1`,
    );
  }
}

export function migrateTriggerFireJournalColumns(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
): void {
  const present = new Set(all('PRAGMA table_info(addon_trigger_fires)').map((col) => col.name));
  if (present.size === 0) {
    return;
  }
  if (!present.has('outcome')) {
    exec(`ALTER TABLE addon_trigger_fires ADD COLUMN outcome TEXT`);
  }
  if (!present.has('reason')) {
    exec(`ALTER TABLE addon_trigger_fires ADD COLUMN reason TEXT`);
  }
  if (!present.has('run_id')) {
    exec(`ALTER TABLE addon_trigger_fires ADD COLUMN run_id TEXT`);
  }
  if (!present.has('title')) {
    exec(`ALTER TABLE addon_trigger_fires ADD COLUMN title TEXT`);
  }
  if (!present.has('summary')) {
    exec(`ALTER TABLE addon_trigger_fires ADD COLUMN summary TEXT`);
  }
  if (!present.has('org_id')) {
    exec(`ALTER TABLE addon_trigger_fires ADD COLUMN org_id TEXT NOT NULL DEFAULT ''`);
    exec(`UPDATE addon_trigger_fires
      SET org_id = substr(instance_id, 1, instr(instance_id, '/') - 1)
      WHERE org_id = '' AND instr(instance_id, '/') > 0`);
  }
  exec(`CREATE UNIQUE INDEX IF NOT EXISTS addon_trigger_fires_identity
    ON addon_trigger_fires (org_id, instance_id, run_key)`);
}

export function migrateAddonTriggerOrgIdentity(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
): void {
  const instances = new Set(
    all('PRAGMA table_info(addon_trigger_instances)').map((col) => col.name),
  );
  if (instances.size > 0) {
    exec(`CREATE UNIQUE INDEX IF NOT EXISTS addon_trigger_instances_identity
      ON addon_trigger_instances (org_id, id)`);
  }
  const scriptRuns = new Set(
    all('PRAGMA table_info(addon_trigger_script_runs)').map((col) => col.name),
  );
  if (scriptRuns.size > 0) {
    exec(`CREATE UNIQUE INDEX IF NOT EXISTS addon_trigger_script_runs_identity
      ON addon_trigger_script_runs (org_id, id)`);
  }
  const pending = new Set(
    all('PRAGMA table_info(addon_trigger_pending_posts)').map((col) => col.name),
  );
  if (pending.size > 0) {
    exec(`CREATE UNIQUE INDEX IF NOT EXISTS addon_trigger_pending_posts_identity
      ON addon_trigger_pending_posts (org_id, run_id)`);
  }
  const deferred = new Set(
    all('PRAGMA table_info(addon_trigger_deferred_posts)').map((col) => col.name),
  );
  if (deferred.size === 0) {
    return;
  }
  if (!deferred.has('org_id')) {
    exec(`ALTER TABLE addon_trigger_deferred_posts ADD COLUMN org_id TEXT NOT NULL DEFAULT ''`);
    exec(`UPDATE addon_trigger_deferred_posts
      SET org_id = json_extract(input_json, '$.context.orgId')
      WHERE org_id = ''
        AND json_valid(input_json)
        AND json_extract(input_json, '$.context.orgId') IS NOT NULL`);
  }
  exec(`CREATE UNIQUE INDEX IF NOT EXISTS addon_trigger_deferred_posts_identity
    ON addon_trigger_deferred_posts (org_id, item_id)`);
}

export function ensureAddonsPlatformSchema(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
): void {
  exec(CREATE_ORG_ADDONS_SQL);
  exec(CREATE_ADDON_BINDINGS_SQL);
  exec(CREATE_ADDON_TRIGGER_INSTANCES_SQL);
  exec(CREATE_ADDON_TRIGGER_FIRES_SQL);
  exec(CREATE_ADDON_TRIGGER_SCRIPT_RUNS_SQL);
  exec(CREATE_ADDON_TRIGGER_PENDING_POSTS_SQL);
  exec(CREATE_ADDON_TRIGGER_DEFERRED_POSTS_SQL);
  exec(CREATE_ADDON_JOB_STATE_SQL);
  exec(CREATE_ADDON_TRANSPORT_BINDINGS_SQL);
  exec(CREATE_ADDON_TRANSPORT_SESSIONS_SQL);
  exec(CREATE_ADDON_TRANSPORT_OUTBOUND_SQL);
  exec(CREATE_ADDON_WORKER_LEASES_SQL);
  if (all) {
    migrateTriggerInstructionsColumn(exec, all);
    migrateTriggerFireJournalColumns(exec, all);
    migrateAddonTriggerOrgIdentity(exec, all);
  }
  exec(`CREATE UNIQUE INDEX IF NOT EXISTS addon_trigger_instances_client_key
    ON addon_trigger_instances (org_id, client_key) WHERE client_key IS NOT NULL`);
}
