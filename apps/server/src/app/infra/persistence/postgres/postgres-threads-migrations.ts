import { sql } from 'kysely';
import { SEED_USER_ACTORS_SQL } from './postgres-actors-migrations.ts';
import type { PostgresMigration } from './postgres-migration-runner.ts';

const THREADS_MIGRATION: PostgresMigration = {
  version: '0048_threads',
  statements: [
    SEED_USER_ACTORS_SQL,
    "ALTER TABLE threads ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'org'",
    'ALTER TABLE threads ADD COLUMN IF NOT EXISTS dm_key text',
    'ALTER TABLE threads DROP CONSTRAINT IF EXISTS threads_kind_check',
    `UPDATE threads SET visibility = 'org' WHERE visibility IS DISTINCT FROM 'org'`,
    `CREATE TABLE IF NOT EXISTS thread_members (
  org_id text NOT NULL,
  thread_id text NOT NULL,
  actor_id text NOT NULL,
  role text NOT NULL DEFAULT 'member',
  joined_at text NOT NULL,
  PRIMARY KEY (org_id, thread_id, actor_id),
  CONSTRAINT thread_members_role_check CHECK (role IN ('owner', 'member')),
  CONSTRAINT thread_members_thread_fkey
    FOREIGN KEY (org_id, thread_id) REFERENCES threads(org_id, id) ON DELETE CASCADE,
  CONSTRAINT thread_members_actor_fkey
    FOREIGN KEY (org_id, actor_id) REFERENCES actors(org_id, id) ON DELETE CASCADE
)`,
    'CREATE INDEX IF NOT EXISTS thread_members_actor_idx ON thread_members(org_id, actor_id, thread_id)',
    `CREATE TABLE IF NOT EXISTS thread_read_states (
  org_id text NOT NULL,
  thread_id text NOT NULL,
  actor_id text NOT NULL,
  last_seen_at text NOT NULL,
  muted_at text,
  PRIMARY KEY (org_id, thread_id, actor_id),
  CONSTRAINT thread_read_states_thread_fkey
    FOREIGN KEY (org_id, thread_id) REFERENCES threads(org_id, id) ON DELETE CASCADE,
  CONSTRAINT thread_read_states_actor_fkey
    FOREIGN KEY (org_id, actor_id) REFERENCES actors(org_id, id) ON DELETE CASCADE
)`,
    `INSERT INTO thread_members (org_id, thread_id, actor_id, role, joined_at)
SELECT ta.org_id, ta.thread_id, a.id, 'member', ta.created_at
FROM thread_agents ta
JOIN actors a
  ON a.org_id = ta.org_id AND a.kind = 'agent' AND a.ref_id = ta.agent_id
ON CONFLICT DO NOTHING`,
    `INSERT INTO thread_read_states (org_id, thread_id, actor_id, last_seen_at, muted_at)
SELECT t.org_id, t.id, a.id, t.updated_at, NULL
FROM threads t
JOIN actors a
  ON a.org_id = t.org_id AND a.kind = 'user' AND a.status = 'active'
WHERE t.last_read_at >= t.updated_at
ON CONFLICT DO NOTHING`,
    `INSERT INTO thread_members (org_id, thread_id, actor_id, role, joined_at)
SELECT p.org_id, p.thread_id, a.id, 'member', p.created_at
FROM thread_participants p
JOIN actors a
  ON a.org_id = p.org_id AND a.kind = 'user' AND a.ref_id = p.provider_user_id
WHERE p.provider = 'app'
ON CONFLICT DO NOTHING`,
    `DELETE FROM thread_participants p
USING actors a
WHERE p.provider = 'app'
  AND a.org_id = p.org_id
  AND a.kind = 'user'
  AND a.ref_id = p.provider_user_id`,
    'DROP TABLE IF EXISTS thread_agents',
    'ALTER TABLE threads DROP COLUMN IF EXISTS last_read_at',
    `CREATE UNIQUE INDEX IF NOT EXISTS threads_dm_key_unique
  ON threads(org_id, dm_key) WHERE dm_key IS NOT NULL`,
  ],
};

const THREAD_MESSAGE_MENTIONS_MIGRATION: PostgresMigration = {
  version: '0050_queue_mentions',
  statements: [
    'ALTER TABLE thread_message_queue ADD COLUMN IF NOT EXISTS mentioned_actor_ids text',
  ],
};

const THREAD_ISSUE_TITLES_MIGRATION: PostgresMigration = {
  version: '0053_thread_issue_titles',
  statements: [
    `UPDATE threads SET title = substring(title from 8) WHERE kind = 'issue' AND title LIKE 'Issue: %'`,
  ],
};

const THREAD_KINDS_MIGRATION: PostgresMigration = {
  version: '0054_thread_kinds',
  statements: ["UPDATE threads SET kind = 'chat' WHERE kind IN ('schedule', 'webhook')"],
};

const THREAD_ORIGIN_MIGRATION: PostgresMigration = {
  version: '0055_thread_origin',
  statements: [],
  run: async (database) => {
    const relations = await sql<{ threads: string | null; triggers: string | null }>`
      SELECT
        to_regclass('threads')::text AS threads,
        to_regclass('addon_trigger_instances')::text AS triggers
    `.execute(database);
    const relation = relations.rows[0];
    if (!relation?.threads || !relation.triggers) {
      return;
    }
    const triggers = await sql<{ target_json: string }>`
      SELECT target_json FROM addon_trigger_instances
    `.execute(database);
    const targetIds = new Set<string>();
    for (const trigger of triggers.rows) {
      const threadId = parseObject(trigger.target_json)?.threadId;
      if (typeof threadId === 'string' && threadId.length > 0) {
        targetIds.add(threadId);
      }
    }
    for (const threadId of targetIds) {
      const threads = await sql<{ policy: string; metadata: string }>`
        SELECT policy, metadata FROM threads WHERE id = ${threadId}
      `.execute(database);
      const thread = threads.rows[0];
      if (!thread || parseObject(thread.policy)?.historyMode !== 'none') {
        continue;
      }
      const metadata = parseObject(thread.metadata) ?? {};
      if (metadata.origin !== undefined) {
        continue;
      }
      await sql`
        UPDATE threads SET metadata = ${JSON.stringify({ ...metadata, origin: 'automation' })}
        WHERE id = ${threadId}
      `.execute(database);
    }
  },
};

function parseObject(raw: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export const ORG_THREADS_MIGRATIONS: readonly PostgresMigration[] = [
  THREADS_MIGRATION,
  THREAD_MESSAGE_MENTIONS_MIGRATION,
  THREAD_ISSUE_TITLES_MIGRATION,
  THREAD_KINDS_MIGRATION,
  THREAD_ORIGIN_MIGRATION,
];
