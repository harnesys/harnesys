import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { runOrgMigration } from './org-migration-runner.ts';
import {
  applyThreadsMigration,
  THREADS_MIGRATION_VERSION,
  threadsMigrationNeedsBackup,
} from './org-migrations.threads.ts';
import { ensureOrgSchema } from './org-sql-ensure.ts';

const NOW = '2026-01-01T00:00:00.000Z';
const BEFORE = '2025-12-01T00:00:00.000Z';

function legacyDatabase(): Database {
  const sqlite = new Database(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  sqlite.exec(`
CREATE TABLE agents (id TEXT PRIMARY KEY, org_id TEXT NOT NULL);
CREATE TABLE issues (id TEXT PRIMARY KEY);
CREATE TABLE actors (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  ref_id TEXT NOT NULL,
  status TEXT NOT NULL
);
CREATE TABLE threads (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'chat' CHECK(kind IN ('chat', 'group', 'schedule', 'webhook', 'issue')),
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
  updated_at TEXT NOT NULL,
  last_read_at TEXT NOT NULL
);
CREATE INDEX threads_org_idx ON threads(org_id);
CREATE TABLE thread_agents (
  org_id TEXT NOT NULL,
  thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (thread_id, agent_id)
);
CREATE TABLE thread_participants (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  provider_user_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  username TEXT,
  role TEXT NOT NULL DEFAULT 'member',
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
  `);
  sqlite.run("INSERT INTO agents (id, org_id) VALUES ('agent-1', 'org-1')");
  sqlite.run(
    "INSERT INTO threads (id, org_id, title, kind, created_at, updated_at, last_read_at) VALUES ('read-thread', 'org-1', 'Read', 'chat', ?, ?, ?)",
    [NOW, NOW, NOW],
  );
  sqlite.run(
    "INSERT INTO threads (id, org_id, title, kind, created_at, updated_at, last_read_at) VALUES ('unread-thread', 'org-1', 'Unread', 'chat', ?, ?, ?)",
    [NOW, NOW, BEFORE],
  );
  sqlite.run(
    "INSERT INTO actors (id, org_id, kind, ref_id, status) VALUES ('actor-agent', 'org-1', 'agent', 'agent-1', 'active')",
  );
  sqlite.run(
    "INSERT INTO actors (id, org_id, kind, ref_id, status) VALUES ('actor-user-1', 'org-1', 'user', 'user-1', 'active')",
  );
  sqlite.run(
    "INSERT INTO actors (id, org_id, kind, ref_id, status) VALUES ('actor-user-2', 'org-1', 'user', 'user-2', 'active')",
  );
  sqlite.run(
    "INSERT INTO actors (id, org_id, kind, ref_id, status) VALUES ('actor-departed', 'org-1', 'user', 'user-3', 'departed')",
  );
  sqlite.run(
    "INSERT INTO thread_agents (org_id, thread_id, agent_id, created_at) VALUES ('org-1', 'read-thread', 'agent-1', ?)",
    [NOW],
  );
  sqlite.run(
    `INSERT INTO thread_participants
       (id, org_id, thread_id, provider, provider_user_id, display_name, first_seen_at, created_at, updated_at)
     VALUES ('p-app', 'org-1', 'read-thread', 'app', 'user-1', 'User One', ?, ?, ?)`,
    [NOW, NOW, NOW],
  );
  sqlite.run(
    `INSERT INTO thread_participants
       (id, org_id, thread_id, provider, provider_user_id, display_name, first_seen_at, created_at, updated_at)
     VALUES ('p-ext', 'org-1', 'read-thread', 'telegram', 'tg-1', 'External', ?, ?, ?)`,
    [NOW, NOW, NOW],
  );
  return sqlite;
}

describe('0048_threads migration', () => {
  test('rebuilds threads, copies agent members, and preserves legacy visibility and read state', () => {
    const sqlite = legacyDatabase();
    try {
      expect(threadsMigrationNeedsBackup(sqlite)).toBe(true);
      const result = runOrgMigration(
        {
          sqlite,
          orgId: 'org-1',
          version: THREADS_MIGRATION_VERSION,
          knownVersions: [THREADS_MIGRATION_VERSION],
          destructive: true,
          now: NOW,
        },
        () => applyThreadsMigration(sqlite),
      );
      expect(result).toEqual({ applied: true });

      const threads = sqlite
        .query('SELECT id, visibility, dm_key FROM threads ORDER BY id')
        .all() as Array<{ id: string; visibility: string; dm_key: string | null }>;
      expect(threads).toEqual([
        { id: 'read-thread', visibility: 'org', dm_key: null },
        { id: 'unread-thread', visibility: 'org', dm_key: null },
      ]);

      const members = sqlite
        .query('SELECT thread_id, actor_id, role FROM thread_members ORDER BY thread_id, actor_id')
        .all() as Array<{ thread_id: string; actor_id: string; role: string }>;
      expect(members).toEqual([
        { thread_id: 'read-thread', actor_id: 'actor-agent', role: 'member' },
        { thread_id: 'read-thread', actor_id: 'actor-user-1', role: 'member' },
      ]);

      const readStates = sqlite
        .query(
          'SELECT thread_id, actor_id, last_seen_at FROM thread_read_states ORDER BY thread_id, actor_id',
        )
        .all() as Array<{ thread_id: string; actor_id: string; last_seen_at: string }>;
      expect(readStates).toEqual([
        { thread_id: 'read-thread', actor_id: 'actor-user-1', last_seen_at: NOW },
        { thread_id: 'read-thread', actor_id: 'actor-user-2', last_seen_at: NOW },
      ]);

      const participants = sqlite
        .query('SELECT id FROM thread_participants ORDER BY id')
        .all() as Array<{ id: string }>;
      expect(participants).toEqual([{ id: 'p-ext' }]);
      expect(
        sqlite
          .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'thread_agents'")
          .get(),
      ).toBeNull();
      expect(
        sqlite
          .query(
            "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'threads_dm_key_unique'",
          )
          .get(),
      ).not.toBeNull();
      expect(sqlite.query('PRAGMA foreign_key_check').all()).toEqual([]);
    } finally {
      sqlite.close();
    }
  });

  test('a fresh final schema needs no backup and the migration is a no-op', () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec('PRAGMA foreign_keys = ON');
      ensureOrgSchema(
        (sql) => sqlite.exec(sql),
        (sql) => sqlite.query(sql).all() as { name: string }[],
        'org-1',
      );
      expect(threadsMigrationNeedsBackup(sqlite)).toBe(false);
      const counts = applyThreadsMigration(sqlite);
      expect(counts).toEqual({
        threads: 0,
        legacyAgentRows: 0,
        agentMembers: 0,
        missingAgentActors: 0,
        readStates: 0,
        foldedParticipants: 0,
      });
      expect(sqlite.query('PRAGMA foreign_key_check').all()).toEqual([]);
    } finally {
      sqlite.close();
    }
  });
});
