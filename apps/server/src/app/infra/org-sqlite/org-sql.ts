import {
  CREATE_SOURCE_MATERIALIZATION_PROJECTIONS_SQL,
  CREATE_SOURCE_MATERIALIZATIONS_SQL,
  CREATE_SOURCES_SQL,
} from './org-sql-sources.ts';
import type { ColumnInfo } from './org-sql-usage.ts';
import { migrateRepositoryWorktreeBranchUniqueIndex } from './org-sql-worktrees.ts';

export {
  CREATE_APPROVALS_SQL,
  CREATE_NOTIFICATIONS_SQL,
  migrateApprovalsResumeStateColumn,
  migrateApprovalsTable,
} from './org-sql-approvals-notifications.ts';
export {
  CREATE_ISSUE_ASSIGNMENTS_SQL,
  CREATE_ISSUE_ATTACHMENTS_SQL,
  CREATE_ISSUE_BOARDS_SQL,
  CREATE_ISSUE_COMMENTS_SQL,
  CREATE_ISSUE_DEPENDENCIES_SQL,
  CREATE_ISSUE_LABELS_SQL,
  CREATE_ISSUES_SQL,
} from './org-sql-issues.ts';
export { CREATE_SECRETS_SQL } from './org-sql-secrets.ts';
export { CREATE_THREAD_LOG_DELETIONS_SQL } from './org-sql-thread-log-deletions.ts';
export { CREATE_THREAD_MESSAGE_QUEUE_SQL } from './org-sql-thread-message-queue.ts';
export { migrateUsageTable } from './org-sql-usage.ts';

export const CREATE_ORGS_SQL = `
CREATE TABLE IF NOT EXISTS orgs (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

export const CREATE_NODES_SQL = `
CREATE TABLE IF NOT EXISTS nodes (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  token_hash TEXT,
  last_seen_at TEXT,
  status TEXT NOT NULL DEFAULT 'offline',
  enrolled_at TEXT NOT NULL,
  disk_free_bytes INTEGER,
  disk_total_bytes INTEGER,
  docker_available INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS nodes_name_unique ON nodes(name);
`;

export function migrateNodesDockerColumn(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
): void {
  if (!all) {
    return;
  }
  const present = new Set(all('PRAGMA table_info(nodes)').map((col) => col.name));
  if (!present.has('docker_available')) {
    exec(`ALTER TABLE nodes ADD COLUMN docker_available INTEGER`);
  }
}

const DROPPED_AGENT_COLUMNS = ['autonomy', 'ask_ops', 'deny_ops'] as const;

export function migrateAgentsPolicyColumns(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
): void {
  if (!all) {
    return;
  }
  const present = new Set(all('PRAGMA table_info(agents)').map((col) => col.name));
  for (const column of DROPPED_AGENT_COLUMNS) {
    if (present.has(column)) {
      exec(`ALTER TABLE agents DROP COLUMN ${column}`);
    }
  }
}

export function migrateStructureColumns(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
): void {
  if (!all) {
    return;
  }
  if (all('PRAGMA table_info(agents)').length > 0) {
    migrateSqliteColumns(exec, all, 'agents', [
      { name: 'owner_actor_id', ddl: 'TEXT REFERENCES actors(id) ON DELETE SET NULL' },
    ]);
  }
  if (all('PRAGMA table_info(departments)').length > 0) {
    migrateSqliteColumns(exec, all, 'departments', [
      { name: 'kind', ddl: `TEXT NOT NULL DEFAULT 'department'` },
      { name: 'description', ddl: `TEXT NOT NULL DEFAULT ''` },
    ]);
  }
  if (all('PRAGMA table_info(issue_boards)').length > 0) {
    migrateSqliteColumns(exec, all, 'issue_boards', [
      { name: 'department_id', ddl: 'TEXT REFERENCES departments(id) ON DELETE SET NULL' },
    ]);
  }
}

export function migrateAgentsExecutionProfileColumn(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
): void {
  if (!all) {
    return;
  }
  const present = new Set(all('PRAGMA table_info(agents)').map((col) => col.name));
  if (!present.has('execution_profile_id')) {
    exec(`ALTER TABLE agents ADD COLUMN execution_profile_id TEXT`);
  }
}

export const CREATE_REPOSITORY_WORKTREES_SQL = `
CREATE TABLE IF NOT EXISTS repository_worktrees (
  id TEXT PRIMARY KEY NOT NULL,
  org_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  host_id TEXT NOT NULL,
  branch TEXT NOT NULL,
  base_commit TEXT,
  state TEXT NOT NULL,
  active_run_id TEXT,
  operation_id TEXT NOT NULL,
  issue_id TEXT,
  last_error_code TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS repository_worktrees_org_operation_unique
  ON repository_worktrees(org_id, operation_id);
CREATE INDEX IF NOT EXISTS repository_worktrees_source_idx
  ON repository_worktrees(org_id, source_id, host_id);
`;

export function migrateSourceMaterializationCloudColumns(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
): void {
  if (!all) {
    return;
  }
  migrateSqliteColumns(exec, all, 'source_materializations', [
    { name: 'last_conflict_paths', ddl: `TEXT NOT NULL DEFAULT '[]'` },
    { name: 'refresh_required', ddl: 'INTEGER NOT NULL DEFAULT 0' },
  ]);
  migrateSqliteColumns(exec, all, 'source_materialization_projections', [
    { name: 'last_conflict_paths', ddl: `TEXT NOT NULL DEFAULT '[]'` },
    { name: 'refresh_required', ddl: 'INTEGER NOT NULL DEFAULT 0' },
  ]);
}

export function migrateSourcesVcsColumns(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
): void {
  if (!all) {
    return;
  }
  migrateSqliteColumns(exec, all, 'sources', [
    { name: 'vcs_json', ddl: 'TEXT' },
    { name: 'availability_json', ddl: `TEXT NOT NULL DEFAULT '[]'` },
    { name: 'description', ddl: 'TEXT' },
  ]);
  const present = all(`PRAGMA table_info(sources)`).length > 0;
  if (!present) {
    return;
  }
  exec(`UPDATE sources SET distribution_json = '{"kind":"host-bound","hostId":"' || (
    SELECT host_id FROM source_materializations m WHERE m.source_id = sources.id LIMIT 1
  ) || '"}'
    WHERE json_extract(distribution_json, '$.kind') = 'git'
      AND EXISTS (SELECT 1 FROM source_materializations m WHERE m.source_id = sources.id)`);
  exec(`UPDATE sources SET distribution_json = '{"kind":"host-bound","hostId":"00000000-0000-4000-8000-000000000000"}'
    WHERE json_extract(distribution_json, '$.kind') = 'git'
      AND NOT EXISTS (SELECT 1 FROM source_materializations m WHERE m.source_id = sources.id)`);
}

function migrateSqliteColumns(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
  table: string,
  columns: Array<{ name: string; ddl: string }>,
): void {
  const present = new Set(all(`PRAGMA table_info(${table})`).map((col) => col.name));
  for (const column of columns) {
    if (!present.has(column.name)) {
      exec(`ALTER TABLE ${table} ADD COLUMN ${column.name} ${column.ddl}`);
    }
  }
}

export function ensureSourcesSchema(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
): number {
  exec(CREATE_SOURCES_SQL);
  exec(CREATE_SOURCE_MATERIALIZATIONS_SQL);
  exec(CREATE_SOURCE_MATERIALIZATION_PROJECTIONS_SQL);
  migrateSourceMaterializationCloudColumns(exec, all);
  exec(CREATE_REPOSITORY_WORKTREES_SQL);
  if (!all) {
    return 0;
  }
  return migrateRepositoryWorktreeBranchUniqueIndex(exec, all);
}
export {
  CREATE_LLM_MODELS_SQL,
  CREATE_LLM_PROVIDERS_SQL,
  migrateLlmModelsOrgId,
} from './org-sql-llm.ts';

export const CREATE_AGENTS_SQL = `
CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  instructions TEXT NOT NULL,
  config TEXT NOT NULL DEFAULT '{}',
  budget_usd_daily REAL,
  level TEXT NOT NULL DEFAULT 'top',
  parent_id TEXT,
  owner_actor_id TEXT REFERENCES actors(id) ON DELETE SET NULL,
  placement TEXT NOT NULL DEFAULT '{"prefer":"any"}',
  execution_profile_id TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS agents_org_id_name_unique
  ON agents(org_id, name);
CREATE INDEX IF NOT EXISTS agents_owner_actor_idx
  ON agents(org_id, owner_actor_id);
`;

export const CREATE_AGENT_CHANGES_SQL = `
CREATE TABLE IF NOT EXISTS agent_changes (
  org_id TEXT NOT NULL,
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  actor_kind TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  run_id TEXT,
  thread_id TEXT,
  operation TEXT NOT NULL,
  status TEXT NOT NULL,
  reason TEXT NOT NULL,
  diff_json TEXT NOT NULL,
  capability_delta_json TEXT NOT NULL,
  approval_id TEXT,
  expires_at TEXT,
  requested_at TEXT NOT NULL,
  applied_at TEXT,
  reverted_at TEXT
);
CREATE INDEX IF NOT EXISTS agent_changes_agent_idx
  ON agent_changes(org_id, agent_id, requested_at);
CREATE INDEX IF NOT EXISTS agent_changes_status_expiry_idx
  ON agent_changes(org_id, status, expires_at);
CREATE UNIQUE INDEX IF NOT EXISTS agent_changes_approval_unique
  ON agent_changes(approval_id) WHERE approval_id IS NOT NULL;
`;

export const CREATE_DEPARTMENTS_SQL = `
CREATE TABLE IF NOT EXISTS departments (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'department',
  description TEXT NOT NULL DEFAULT '',
  parent_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS departments_org_id_name_unique
  ON departments(org_id, name);
`;

export const CREATE_DEPARTMENT_MEMBERS_SQL = `
CREATE TABLE IF NOT EXISTS department_members (
  org_id TEXT NOT NULL,
  department_id TEXT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('lead','deputy','member')),
  is_primary INTEGER NOT NULL DEFAULT 0,
  joined_at TEXT NOT NULL,
  PRIMARY KEY (org_id, department_id, actor_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS department_members_one_lead
  ON department_members(org_id, department_id) WHERE role = 'lead';
CREATE UNIQUE INDEX IF NOT EXISTS department_members_one_primary
  ON department_members(org_id, actor_id) WHERE is_primary = 1;
CREATE INDEX IF NOT EXISTS department_members_actor_idx
  ON department_members(org_id, actor_id);
`;

export const CREATE_MODE_PRESETS_SQL = `
CREATE TABLE IF NOT EXISTS mode_presets (
  org_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  instructions TEXT NOT NULL DEFAULT '',
  skills_json TEXT NOT NULL DEFAULT '[]',
  tools_json TEXT NOT NULL DEFAULT 'null',
  packs_json TEXT NOT NULL DEFAULT '{}',
  disabled_tools_json TEXT NOT NULL DEFAULT '[]',
  exposure_json TEXT NOT NULL DEFAULT '{}',
  permissions_json TEXT NOT NULL DEFAULT '{}',
  builtin INTEGER NOT NULL DEFAULT 0,
  installed_by_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (org_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS mode_presets_org_id_name_unique
  ON mode_presets(org_id, name);
`;

export const CREATE_PLUGINS_SQL = `
CREATE TABLE IF NOT EXISTS plugins (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  source TEXT NOT NULL,
  revision TEXT NOT NULL,
  path TEXT NOT NULL,
  data_path TEXT NOT NULL,
  format TEXT,
  grants TEXT NOT NULL DEFAULT '{}',
  options TEXT NOT NULL DEFAULT '{}',
  registry_id TEXT,
  catalog_plugin_name TEXT,
  installed_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS plugins_org_id_name_unique
  ON plugins(org_id, name);

CREATE TABLE IF NOT EXISTS plugin_approvals (
  org_id TEXT NOT NULL,
  plugin_name TEXT NOT NULL,
  server_id TEXT NOT NULL,
  approved_at TEXT NOT NULL,
  PRIMARY KEY (org_id, plugin_name, server_id)
);

CREATE TABLE IF NOT EXISTS plugin_server_state (
  plugin_name TEXT NOT NULL,
  server_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  disabled_at TEXT NOT NULL,
  PRIMARY KEY (plugin_name, server_id, org_id),
  FOREIGN KEY (org_id, plugin_name) REFERENCES plugins(org_id, name) ON DELETE CASCADE
);
`;

export const CREATE_ADDONS_SQL = `
CREATE TABLE IF NOT EXISTS addons (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  version TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT 'puzzle',
  tags_json TEXT NOT NULL DEFAULT '[]',
  root TEXT NOT NULL,
  entry TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('discovered', 'installed', 'enabled')),
  enabled_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS addons_org_id_idx ON addons(org_id);

CREATE TABLE IF NOT EXISTS addon_config (
  org_id TEXT NOT NULL,
  addon_id TEXT NOT NULL,
  values_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (org_id, addon_id)
);
`;

export const CREATE_KNOWLEDGE_SQL = `
CREATE TABLE IF NOT EXISTS knowledge_chunks (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  uri TEXT NOT NULL,
  title TEXT,
  text TEXT NOT NULL,
  embedding BLOB,
  embed_model TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS knowledge_chunks_source_idx
  ON knowledge_chunks(source_id);
CREATE INDEX IF NOT EXISTS knowledge_chunks_source_uri_idx
  ON knowledge_chunks(source_id, uri);
CREATE UNIQUE INDEX IF NOT EXISTS knowledge_chunks_org_id_uq
  ON knowledge_chunks(org_id, id);

CREATE TABLE IF NOT EXISTS knowledge_roots (
  org_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  path TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (source_id, path)
);
CREATE UNIQUE INDEX IF NOT EXISTS knowledge_roots_org_source_path_uq
  ON knowledge_roots(org_id, source_id, path);

CREATE TABLE IF NOT EXISTS knowledge_settings (
  org_id TEXT NOT NULL,
  source_id TEXT PRIMARY KEY NOT NULL,
  entire_source INTEGER NOT NULL DEFAULT 0,
  backend TEXT NOT NULL DEFAULT 'fts',
  embed_provider TEXT,
  embed_model TEXT,
  watch_enabled INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  CHECK(backend IN ('fts', 'vector'))
);
CREATE UNIQUE INDEX IF NOT EXISTS knowledge_settings_org_source_uq
  ON knowledge_settings(org_id, source_id);

CREATE TABLE IF NOT EXISTS knowledge_files (
  org_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  uri TEXT NOT NULL,
  status TEXT NOT NULL,
  skip_reason TEXT,
  mtime_ms INTEGER,
  size_bytes INTEGER,
  content_hash TEXT,
  chunk_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (source_id, uri),
  CHECK(status IN ('pending', 'indexed', 'skipped', 'error'))
);
CREATE INDEX IF NOT EXISTS knowledge_files_source_status_idx
  ON knowledge_files(source_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS knowledge_files_org_source_uri_uq
  ON knowledge_files(org_id, source_id, uri);

CREATE TABLE IF NOT EXISTS knowledge_index_state (
  org_id TEXT NOT NULL,
  source_id TEXT PRIMARY KEY NOT NULL,
  status TEXT NOT NULL DEFAULT 'idle',
  phase TEXT,
  processed INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  started_at TEXT,
  finished_at TEXT,
  CHECK(status IN ('idle', 'running', 'error'))
);
CREATE UNIQUE INDEX IF NOT EXISTS knowledge_index_state_org_source_uq
  ON knowledge_index_state(org_id, source_id);
`;

export const CREATE_KNOWLEDGE_FTS_SQL = [
  `CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_chunks_fts USING fts5(
    title,
    text,
    content='knowledge_chunks',
    content_rowid='rowid'
  );`,
  `CREATE TRIGGER IF NOT EXISTS knowledge_chunks_ai AFTER INSERT ON knowledge_chunks BEGIN
    INSERT INTO knowledge_chunks_fts(rowid, title, text)
      VALUES (new.rowid, new.title, new.text);
  END;`,
  `CREATE TRIGGER IF NOT EXISTS knowledge_chunks_ad AFTER DELETE ON knowledge_chunks BEGIN
    INSERT INTO knowledge_chunks_fts(knowledge_chunks_fts, rowid, title, text)
      VALUES('delete', old.rowid, old.title, old.text);
  END;`,
  `CREATE TRIGGER IF NOT EXISTS knowledge_chunks_au AFTER UPDATE ON knowledge_chunks BEGIN
    INSERT INTO knowledge_chunks_fts(knowledge_chunks_fts, rowid, title, text)
      VALUES('delete', old.rowid, old.title, old.text);
    INSERT INTO knowledge_chunks_fts(rowid, title, text)
      VALUES (new.rowid, new.title, new.text);
  END;`,
] as const;

export function ensureKnowledgeFts(exec: (sql: string) => void): void {
  for (const statement of CREATE_KNOWLEDGE_FTS_SQL) {
    try {
      exec(statement);
    } catch {
      // FTS/triggers may already exist from a partial bootstrap
    }
  }
}

export const THREADS_TABLE_BODY_SQL = `
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'chat',
  visibility TEXT NOT NULL DEFAULT 'org' CHECK(visibility IN ('org', 'members')),
  dm_key TEXT,
  auto_reply_agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
  policy TEXT NOT NULL DEFAULT '{"version":1}',
  last_thread_seq INTEGER NOT NULL DEFAULT 0,
  conversation_count INTEGER NOT NULL DEFAULT 0,
  parent_thread_id TEXT REFERENCES threads(id) ON DELETE SET NULL,
  fork_at TEXT,
  inherited_event_count TEXT NOT NULL DEFAULT '0',
  metadata TEXT NOT NULL DEFAULT '{}',
  issue_id TEXT REFERENCES issues(id) ON DELETE CASCADE,
  run_profile_id TEXT,
  run_directory TEXT,
  workspace_ref TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
`;

export const CREATE_THREADS_DM_INDEX_SQL = `
CREATE UNIQUE INDEX IF NOT EXISTS threads_dm_key_unique
  ON threads(org_id, dm_key) WHERE dm_key IS NOT NULL;
`;

export const THREADS_INDEXES_SQL = `
CREATE INDEX IF NOT EXISTS threads_org_idx ON threads(org_id);
CREATE INDEX IF NOT EXISTS threads_issue_idx ON threads(issue_id);
${CREATE_THREADS_DM_INDEX_SQL}
`;

export const CREATE_THREADS_SQL = `
CREATE TABLE IF NOT EXISTS threads (${THREADS_TABLE_BODY_SQL});
CREATE INDEX IF NOT EXISTS threads_org_idx ON threads(org_id);
`;

export function migrateThreadsDmKeyIndex(
  exec: (sql: string) => void,
  all?: (sql: string) => Array<{ name: string }>,
): void {
  if (!all) {
    return;
  }
  const columns = new Set(all('PRAGMA table_info(threads)').map((column) => column.name));
  if (columns.has('dm_key')) {
    exec(CREATE_THREADS_DM_INDEX_SQL);
  }
}

export const CREATE_THREAD_MEMBERS_SQL = `
CREATE TABLE IF NOT EXISTS thread_members (
  org_id TEXT NOT NULL,
  thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('owner', 'member')),
  joined_at TEXT NOT NULL,
  PRIMARY KEY (org_id, thread_id, actor_id)
);
CREATE INDEX IF NOT EXISTS thread_members_actor_idx
  ON thread_members(org_id, actor_id, thread_id);
`;

export const CREATE_THREAD_READ_STATES_SQL = `
CREATE TABLE IF NOT EXISTS thread_read_states (
  org_id TEXT NOT NULL,
  thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  last_seen_at TEXT NOT NULL,
  muted_at TEXT,
  PRIMARY KEY (org_id, thread_id, actor_id)
);
`;

export const CREATE_THREADS_ISSUE_IDX_SQL = `
CREATE INDEX IF NOT EXISTS threads_issue_idx ON threads(issue_id);
`;

export const CREATE_THREAD_PARTICIPANTS_SQL = `
CREATE TABLE IF NOT EXISTS thread_participants (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  provider_user_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  username TEXT,
  role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('member', 'blocked')),
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS thread_participants_identity_idx
  ON thread_participants(thread_id, provider, provider_user_id);
CREATE INDEX IF NOT EXISTS thread_participants_thread_idx ON thread_participants(thread_id);
`;

export function migrateThreadsInheritedEventCount(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
): void {
  if (!all) {
    return;
  }
  const present = new Set(all('PRAGMA table_info(threads)').map((col) => col.name));
  if (!present.has('inherited_event_count')) {
    exec(`ALTER TABLE threads ADD COLUMN inherited_event_count TEXT NOT NULL DEFAULT '0'`);
  }
}

/**
 * Existing threads keep their historical responder behavior: group threads
 * answered unaddressed messages via the auto-reply fallback, chat threads
 * always answered. Both map to 'auto' in the unified responder-mode model,
 * so backfill explicitly; the 'mention' kind default only affects new rows.
 */
export function backfillThreadsResponderMode(exec: (sql: string) => void): void {
  exec(`UPDATE threads SET policy = json_set(policy, '$.responderMode', 'auto')
    WHERE json_extract(policy, '$.responderMode') IS NULL`);
}

// Truncation used to persist open-ended ranges (to_thread_seq = 0), and threadSeq
// never decreases after a truncation: every later sync then dropped the replayed
// message together with everything created after it. Close the range at the highest
// deleted seq, i.e. the seq just below the first surviving row.
export function migrateThreadLogDeletionsClosedRange(exec: (sql: string) => void): void {
  exec(`UPDATE thread_log_deletions
    SET to_thread_seq = MAX(
      from_thread_seq,
      COALESCE(
        (SELECT MIN(e.thread_seq) - 1 FROM run_events e
          WHERE e.thread_id = thread_log_deletions.thread_id
            AND e.thread_seq > thread_log_deletions.from_thread_seq),
        (SELECT t.last_thread_seq FROM threads t WHERE t.id = thread_log_deletions.thread_id),
        from_thread_seq
      )
    )
    WHERE to_thread_seq = 0`);
}

export const CREATE_BOARD_STATUSES_SQL = `
CREATE TABLE IF NOT EXISTS board_statuses (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  board_id TEXT NOT NULL REFERENCES issue_boards(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  label TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('backlog', 'started', 'finished', 'cancelled')),
  "order" INTEGER NOT NULL DEFAULT 0,
  color TEXT,
  is_entry INTEGER NOT NULL DEFAULT 0,
  max_runs_per_status INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS board_statuses_board_key_idx
  ON board_statuses(org_id, board_id, key);
CREATE INDEX IF NOT EXISTS board_statuses_board_order_idx
  ON board_statuses(org_id, board_id, "order");
`;

export const CREATE_BOARD_RULES_SQL = `
CREATE TABLE IF NOT EXISTS board_rules (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  board_id TEXT NOT NULL REFERENCES issue_boards(id) ON DELETE CASCADE,
  name TEXT,
  trigger_type TEXT NOT NULL,
  trigger_payload TEXT NOT NULL DEFAULT '{}',
  conditions TEXT NOT NULL DEFAULT '[]',
  guards TEXT NOT NULL DEFAULT '[]',
  actions TEXT NOT NULL DEFAULT '[]',
  position INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_by_user_id TEXT,
  created_by_actor_id TEXT REFERENCES actors(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS board_rules_board_idx ON board_rules(board_id, position);
`;

export const CREATE_ISSUE_EXECUTIONS_ISSUE_UPDATED_INDEX_SQL = `
CREATE INDEX IF NOT EXISTS issue_executions_issue_updated_idx
  ON issue_executions(org_id, issue_id, updated_at);
`;

export const CREATE_ISSUE_EXECUTIONS_SQL = `
CREATE TABLE IF NOT EXISTS issue_executions (
  id TEXT PRIMARY KEY NOT NULL,
  org_id TEXT NOT NULL,
  issue_id TEXT NOT NULL,
  run_id TEXT,
  agent_id TEXT NOT NULL,
  worktree_id TEXT,
  correlation_id TEXT NOT NULL,
  lease_epoch INTEGER NOT NULL DEFAULT 1,
  state TEXT NOT NULL,
  requested_status TEXT NOT NULL,
  rule_id TEXT,
  profile_id TEXT,
  outcome TEXT,
  stop_reason TEXT,
  settled_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS issue_executions_active_issue_unique
  ON issue_executions(org_id, issue_id)
  WHERE state IN ('reserved', 'active', 'handoff');
CREATE UNIQUE INDEX IF NOT EXISTS issue_executions_org_correlation_unique
  ON issue_executions(org_id, correlation_id)
  WHERE state IN ('reserved', 'active', 'handoff');
CREATE INDEX IF NOT EXISTS issue_executions_run_idx ON issue_executions(org_id, run_id);
${CREATE_ISSUE_EXECUTIONS_ISSUE_UPDATED_INDEX_SQL}
`;

export const CREATE_SIGNALS_SQL = `
CREATE TABLE IF NOT EXISTS signals (
  org_id TEXT NOT NULL DEFAULT '',
  key TEXT PRIMARY KEY NOT NULL,
  fired_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS signals_org_key_unique ON signals(org_id, key);
`;

export function migrateIssueExecutionCorrelationIndex(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
): void {
  if (!all) {
    return;
  }
  const rows = all(
    `SELECT name, sql FROM sqlite_master WHERE type = 'index' AND name = 'issue_executions_org_correlation_unique'`,
  ) as Array<{ name?: string; sql?: string | null }>;
  const createSql = rows[0]?.sql ?? '';
  if (!createSql || createSql.includes('WHERE')) {
    return;
  }
  exec('DROP INDEX IF EXISTS issue_executions_org_correlation_unique');
  exec(`CREATE UNIQUE INDEX IF NOT EXISTS issue_executions_org_correlation_unique
  ON issue_executions(org_id, correlation_id)
  WHERE state IN ('reserved', 'active', 'handoff')`);
}

export { CREATE_RUN_EVENTS_SQL, CREATE_RUNS_SQL } from './org-sql-run-org.ts';

export const CREATE_RUN_SNAPSHOTS_SQL = `
CREATE TABLE IF NOT EXISTS run_snapshots (
  org_id TEXT NOT NULL DEFAULT '',
  run_id TEXT PRIMARY KEY REFERENCES runs(run_id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  snapshot TEXT NOT NULL,
  status TEXT NOT NULL,
  runtime_version TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS run_snapshots_org_run_unique ON run_snapshots(org_id, run_id);
CREATE INDEX IF NOT EXISTS run_snapshots_session_idx ON run_snapshots(session_id);
`;

export const CREATE_COMPACTION_REQUESTS_SQL = `
CREATE TABLE IF NOT EXISTS compaction_requests (
  org_id TEXT NOT NULL DEFAULT '',
  request_id TEXT PRIMARY KEY NOT NULL,
  thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  target_run_id TEXT NOT NULL,
  status TEXT NOT NULL,
  outcome_json TEXT,
  queued_at TEXT NOT NULL,
  settled_at TEXT
);
CREATE INDEX IF NOT EXISTS compaction_requests_thread_idx
  ON compaction_requests(thread_id, status);
CREATE INDEX IF NOT EXISTS compaction_requests_org_thread_idx
  ON compaction_requests(org_id, thread_id, status);
`;

export const CREATE_ATTACHMENTS_SQL = `
CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  media_type TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'file',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  path TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS attachments_thread_idx ON attachments(org_id, thread_id);
`;

export const CREATE_USAGE_SQL = `
CREATE TABLE IF NOT EXISTS usage (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT '',
  ts TEXT NOT NULL,
  thread_id TEXT,
  project_id TEXT,
  user_id TEXT,
  agent_id TEXT,
  run_id TEXT NOT NULL,
  model TEXT NOT NULL,
  model_id TEXT,
  input_tokens INTEGER NOT NULL,
  output_tokens INTEGER NOT NULL,
  cache_read_tokens INTEGER,
  cache_write_tokens INTEGER,
  reasoning_tokens INTEGER,
  images INTEGER,
  duration_ms INTEGER,
  request_kind TEXT NOT NULL DEFAULT 'chat',
  cost_usd REAL NOT NULL DEFAULT 0,
  pricing_source TEXT NOT NULL DEFAULT 'none',
  provider_cost_usd REAL,
  input_price_per_1m REAL,
  output_price_per_1m REAL,
  cache_read_price_per_1m REAL,
  cache_write_price_per_1m REAL,
  image_price_usd REAL,
  request_price_usd REAL,
  idempotency_key TEXT
);
CREATE INDEX IF NOT EXISTS usage_ts_idx ON usage(ts);
CREATE INDEX IF NOT EXISTS usage_agent_idx ON usage(agent_id);
CREATE INDEX IF NOT EXISTS usage_project_idx ON usage(project_id);

CREATE TABLE IF NOT EXISTS budget_marks (
  org_id TEXT NOT NULL DEFAULT '',
  entity_id TEXT NOT NULL,
  scope TEXT NOT NULL,
  percent INTEGER NOT NULL,
  marked_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS price_overrides (
  org_id TEXT NOT NULL DEFAULT '',
  model_id TEXT PRIMARY KEY,
  input_per_1m REAL NOT NULL,
  output_per_1m REAL NOT NULL
);
`;

export const DROP_LEGACY_TRIGGERS_SQL = `
DROP TABLE IF EXISTS schedules;
DROP TABLE IF EXISTS schedule_fires;
DROP TABLE IF EXISTS webhooks;
`;

export const CREATE_THREAD_PLANS_SQL = `
CREATE TABLE IF NOT EXISTS thread_plans (
  org_id TEXT NOT NULL,
  thread_id TEXT NOT NULL,
  snapshot_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS thread_plans_thread_idx ON thread_plans(thread_id);
CREATE INDEX IF NOT EXISTS thread_plans_org_idx ON thread_plans(org_id);
`;

export function migrateThreadPlansTable(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
): void {
  const columns = all(`PRAGMA table_info(thread_plans)`).map((column) => column.name);
  if (columns.length === 0) {
    return;
  }
  if (!columns.includes('created_at')) {
    exec(`ALTER TABLE thread_plans ADD COLUMN created_at TEXT NOT NULL DEFAULT ''`);
  }
}

export const CREATE_AGENT_MEMORY_SQL = `
CREATE TABLE IF NOT EXISTS memory_pins (
  org_id TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  key TEXT NOT NULL,
  text TEXT NOT NULL,
  source TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS memory_pins_org_agent_key_idx
  ON memory_pins(org_id, agent_name, key);

CREATE TABLE IF NOT EXISTS memory_facts (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  scope TEXT NOT NULL,
  text TEXT NOT NULL,
  key TEXT,
  thread_id TEXT,
  source TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  importance INTEGER NOT NULL DEFAULT 5,
  last_accessed_at TEXT,
  access_count INTEGER NOT NULL DEFAULT 0,
  superseded_by TEXT,
  archived_at TEXT,
  embedding BLOB,
  embedding_model TEXT,
  embed_error TEXT
);
CREATE INDEX IF NOT EXISTS memory_facts_lookup_idx
  ON memory_facts(org_id, agent_name, scope, key);
`;

export const CREATE_MEMORY_CONSOLIDATIONS_SQL = `
CREATE TABLE IF NOT EXISTS memory_consolidations (
  org_id TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  thread_id TEXT NOT NULL,
  last_run_id TEXT NOT NULL DEFAULT '',
  last_seq INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (org_id, agent_name, thread_id)
);
`;

export const CREATE_MEMORY_REFLECTS_SQL = `
CREATE TABLE IF NOT EXISTS memory_reflects (
  org_id TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  last_reflected_at TEXT NOT NULL,
  PRIMARY KEY (org_id, agent_name)
);
`;

export const CREATE_MEMORY_PROMOTIONS_SQL = `
CREATE TABLE IF NOT EXISTS memory_promotions (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  fact_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
  instruction_block TEXT,
  created_at TEXT NOT NULL,
  decided_at TEXT,
  decided_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS memory_promotions_org_agent_fact_idx
  ON memory_promotions(org_id, agent_name, fact_id);
`;

export const CREATE_EXECUTION_PROFILES_SQL = `
CREATE TABLE IF NOT EXISTS execution_profiles (
  id TEXT PRIMARY KEY NOT NULL,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  system INTEGER NOT NULL DEFAULT 0,
  normalized_name TEXT NOT NULL,
  isolation TEXT NOT NULL DEFAULT 'host',
  docker_image TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS execution_profiles_org_id_normalized_name_unique
  ON execution_profiles(org_id, normalized_name);
`;

export function migrateExecutionProfileIsolation(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
): void {
  if (!all) {
    return;
  }
  migrateSqliteColumns(exec, all, 'execution_profiles', [
    { name: 'isolation', ddl: `TEXT NOT NULL DEFAULT 'host'` },
    { name: 'docker_image', ddl: 'TEXT' },
  ]);
}

export const CREATE_EXECUTION_PROFILE_NODES_SQL = `
CREATE TABLE IF NOT EXISTS execution_profile_nodes (
  profile_id TEXT NOT NULL REFERENCES execution_profiles(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (profile_id, node_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS execution_profile_nodes_profile_node_unique
  ON execution_profile_nodes(profile_id, node_id);
`;

export const CREATE_ORG_EXECUTION_SETTINGS_SQL = `
CREATE TABLE IF NOT EXISTS org_execution_settings (
  org_id TEXT PRIMARY KEY NOT NULL,
  default_profile_id TEXT,
  updated_at TEXT NOT NULL
);
`;

export const CREATE_ORG_MEMORY_SETTINGS_SQL = `
CREATE TABLE IF NOT EXISTS org_memory_settings (
  org_id TEXT PRIMARY KEY NOT NULL,
  embed_model_id TEXT,
  decision_model_id TEXT,
  triage_rubric TEXT,
  last_crawl_at TEXT,
  last_crawl_summary TEXT,
  updated_at TEXT NOT NULL
);
`;

export const CREATE_MODEL_QUOTA_WINDOWS_SQL = `
CREATE TABLE IF NOT EXISTS model_quota_windows (
  model_key TEXT NOT NULL,
  bucket TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0,
  tokens INTEGER NOT NULL DEFAULT 0,
  reserved_requests INTEGER NOT NULL DEFAULT 0,
  reserved_tokens INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (model_key, bucket)
);
`;
