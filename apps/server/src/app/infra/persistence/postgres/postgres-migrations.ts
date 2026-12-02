import { type Kysely, sql } from 'kysely';
import type { OrgDB } from '../schema/org-db.ts';

const MIGRATION_LOCK_NAME = 'harnesys_org_schema_migrations';

interface PostgresMigration {
  readonly version: string;
  readonly statements: readonly string[];
}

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

const ORG_SCHEMA_MIGRATIONS: readonly PostgresMigration[] = [
  ORG_RUN_PATH_MIGRATION,
  ORG_THREAD_AGENTS_MIGRATION,
  ORG_THREAD_LOG_DELETIONS_MIGRATION,
  ORG_THREAD_MESSAGE_QUEUE_MIGRATION,
  ORG_THREAD_PERIPHERALS_MIGRATION,
  ORG_THREAD_PARTICIPANTS_MIGRATION,
];

export async function migrateOrgSchema(database: Kysely<OrgDB>): Promise<void> {
  await database.transaction().execute(async (transaction) => {
    await sql`SELECT pg_advisory_xact_lock(hashtext(${MIGRATION_LOCK_NAME}))`.execute(transaction);
    await sql`
      CREATE TABLE IF NOT EXISTS org_schema_migrations (
        version text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `.execute(transaction);
    const applied = await sql<{ version: string }>`
      SELECT version FROM org_schema_migrations
    `.execute(transaction);
    const appliedVersions = new Set(applied.rows.map((row) => row.version));
    for (const migration of ORG_SCHEMA_MIGRATIONS) {
      if (appliedVersions.has(migration.version)) {
        continue;
      }
      for (const statement of migration.statements) {
        await sql.raw(statement).execute(transaction);
      }
      await sql`
        INSERT INTO org_schema_migrations (version) VALUES (${migration.version})
      `.execute(transaction);
    }
  });
}
