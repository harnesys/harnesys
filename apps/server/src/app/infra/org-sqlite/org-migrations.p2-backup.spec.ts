import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadUserActorSeeds } from '../identity-sqlite/identity-user-actor-seed.ts';
import { runOrgMigrations } from './org-migrations.ts';

const NOW = '2026-12-03T00:00:00.000Z';
const BEFORE = '2026-12-01T00:00:00.000Z';
const ORG_ID = 'org-1';

let home = '';

function identityDb(): string {
  const dir = mkdtempSync(join(tmpdir(), 'harnesys-p2-backup-'));
  home = dir;
  const path = join(dir, 'identity.db');
  const sqlite = new Database(path, { create: true });
  try {
    sqlite.exec(`
CREATE TABLE users (
  id TEXT PRIMARY KEY NOT NULL,
  login TEXT NOT NULL,
  name TEXT NOT NULL,
  avatar TEXT,
  color TEXT,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE memberships (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id TEXT NOT NULL,
  capabilities_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, org_id)
);
`);
    sqlite.run(
      `INSERT INTO users (id, login, name, avatar, color, password_hash, created_at, updated_at)
       VALUES ('user-1', 'mike_s', 'Mike', NULL, 'green', 'hash', ?, ?),
              ('user-2', 'farlend', 'Farlend', NULL, NULL, 'hash', ?, ?)`,
      [NOW, NOW, NOW, NOW],
    );
    sqlite.run(
      `INSERT INTO memberships (user_id, org_id, capabilities_json, updated_at)
       VALUES ('user-1', ?, '["desk.read"]', ?),
              ('user-2', ?, '["desk.read"]', ?)`,
      [ORG_ID, NOW, ORG_ID, NOW],
    );
  } finally {
    sqlite.close();
  }
  return path;
}

function oldCodeP2Backup(): Database {
  const sqlite = new Database(':memory:');
  sqlite.exec(`
CREATE TABLE org_schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL);
INSERT INTO org_schema_migrations (version, applied_at)
VALUES ('0042_actors', '${NOW}'), ('0043_structure', '${NOW}'), ('0044_notifications', '${NOW}');
CREATE TABLE actors (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  ref_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  handle TEXT,
  avatar TEXT,
  color TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  listed INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (org_id, kind, ref_id)
);
CREATE TABLE issue_boards (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE issues (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  board_id TEXT NOT NULL REFERENCES issue_boards(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status_key TEXT NOT NULL,
  priority INTEGER NOT NULL DEFAULT 3,
  type TEXT NOT NULL DEFAULT 'task',
  assignee_agent_id TEXT,
  labels TEXT NOT NULL DEFAULT '[]',
  parent_issue_id TEXT REFERENCES issues(id) ON DELETE CASCADE,
  due_date TEXT,
  closed_at TEXT,
  fire_trail TEXT NOT NULL DEFAULT '[]',
  blocked_reason TEXT,
  retry_at TEXT,
  source_id TEXT,
  workspace_subpath TEXT,
  worktree_base_branch TEXT,
  branch TEXT,
  worktree_on_status TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE issue_comments (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);
CREATE TABLE issue_dependencies (
  org_id TEXT NOT NULL,
  issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  depends_on_issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE issue_attachments (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);
CREATE TABLE issue_executions (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  issue_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  correlation_id TEXT NOT NULL,
  lease_epoch INTEGER NOT NULL DEFAULT 1,
  state TEXT NOT NULL,
  requested_status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE board_rules (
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
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE agents (id TEXT PRIMARY KEY);
CREATE TABLE threads (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'chat',
  auto_reply_agent_id TEXT,
  policy TEXT NOT NULL DEFAULT '{"version":1}',
  last_thread_seq INTEGER NOT NULL DEFAULT 0,
  conversation_count INTEGER NOT NULL DEFAULT 0,
  parent_thread_id TEXT,
  fork_at TEXT,
  inherited_event_count TEXT NOT NULL DEFAULT '0',
  metadata TEXT NOT NULL DEFAULT '{}',
  issue_id TEXT,
  run_profile_id TEXT,
  run_directory TEXT,
  workspace_ref TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_read_at TEXT NOT NULL
);
CREATE TABLE thread_participants (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  thread_id TEXT NOT NULL,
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
  sqlite.run(
    `INSERT INTO issue_boards (id, org_id, name, created_at, updated_at)
     VALUES ('board-1', ?, 'Board', ?, ?)`,
    [ORG_ID, NOW, NOW],
  );
  sqlite.run(
    `INSERT INTO board_rules
       (id, org_id, board_id, trigger_type, actions, created_by_user_id, created_at, updated_at)
     VALUES ('rule-1', ?, 'board-1', 'issue_created', '[]', 'user-1', ?, ?)`,
    [ORG_ID, NOW, NOW],
  );
  for (let index = 0; index < 7; index += 1) {
    sqlite.run(
      `INSERT INTO threads
         (id, org_id, title, kind, created_at, updated_at, last_read_at)
       VALUES (?, ?, ?, 'chat', ?, ?, ?)`,
      [`read-${index}`, ORG_ID, `Read ${index}`, NOW, NOW, NOW],
    );
  }
  for (let index = 0; index < 3; index += 1) {
    sqlite.run(
      `INSERT INTO threads
         (id, org_id, title, kind, created_at, updated_at, last_read_at)
       VALUES (?, ?, ?, 'chat', ?, ?, ?)`,
      [`unread-${index}`, ORG_ID, `Unread ${index}`, NOW, NOW, BEFORE],
    );
  }
  for (let index = 0; index < 3; index += 1) {
    sqlite.run(
      `INSERT INTO thread_participants
         (id, org_id, thread_id, provider, provider_user_id, display_name,
          first_seen_at, created_at, updated_at)
       VALUES (?, ?, ?, 'app', 'user-1', 'Mike', ?, ?, ?)`,
      [`p-app-${index}`, ORG_ID, `read-${index}`, NOW, NOW, NOW],
    );
  }
  return sqlite;
}

afterEach(() => {
  if (home.length > 0) {
    rmSync(home, { recursive: true, force: true });
    home = '';
  }
});

describe('old-code P2 backup seed repair', () => {
  test('seeds user actors before P4/P6 when 0042 is already applied', () => {
    const sqlite = oldCodeP2Backup();
    try {
      const seeds = loadUserActorSeeds({ identityDbPath: identityDb }, ORG_ID);
      expect(seeds).toHaveLength(2);

      runOrgMigrations(sqlite, ORG_ID, seeds);

      expect(
        sqlite.query("SELECT COUNT(*) AS count FROM actors WHERE kind = 'user'").get(),
      ).toEqual({ count: 2 });
      expect(sqlite.query('SELECT COUNT(*) AS count FROM thread_read_states').get()).toEqual({
        count: 14,
      });
      expect(
        sqlite
          .query(
            `SELECT COUNT(*) AS count FROM thread_participants
             WHERE provider = 'app' AND provider_user_id = 'user-1'`,
          )
          .get(),
      ).toEqual({ count: 0 });
      expect(
        sqlite
          .query('SELECT COUNT(*) AS count FROM board_rules WHERE created_by_actor_id IS NOT NULL')
          .get(),
      ).toEqual({ count: 1 });
      expect(sqlite.query('PRAGMA foreign_key_check').all()).toEqual([]);
    } finally {
      sqlite.close();
    }
  });
});
