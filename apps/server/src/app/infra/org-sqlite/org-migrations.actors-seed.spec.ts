import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadUserActorSeeds } from '../identity-sqlite/identity-user-actor-seed.ts';
import { runOrgMigration } from './org-migration-runner.ts';
import { applyRuleTargetsMigration } from './org-migrations.rules.ts';
import { applyThreadsMigration } from './org-migrations.threads.ts';
import { applyActorsMigration } from './org-sql-actors.ts';

const NOW = '2026-12-03T00:00:00.000Z';
const BEFORE = '2026-12-01T00:00:00.000Z';
const ORG_ID = 'org-1';

let home = '';

function identityDb(): string {
  const dir = mkdtempSync(join(tmpdir(), 'harnesys-actor-seed-'));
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
       VALUES ('user-1', 'Anna Petrova', 'Anna Petrova', 'data:image/png;base64,avatar', 'red', 'hash', ?, ?)`,
      [NOW, NOW],
    );
    sqlite.run(
      `INSERT INTO memberships (user_id, org_id, capabilities_json, updated_at)
       VALUES ('user-1', ?, '["desk.read"]', ?)`,
      [ORG_ID, NOW],
    );
    sqlite.run(
      `INSERT INTO users (id, login, name, avatar, color, password_hash, created_at, updated_at)
       VALUES ('user-2', 'Other Org', 'Other Org', NULL, NULL, 'hash', ?, ?)`,
      [NOW, NOW],
    );
    sqlite.run(
      `INSERT INTO memberships (user_id, org_id, capabilities_json, updated_at)
       VALUES ('user-2', 'other-org', '["desk.read"]', ?)`,
      [NOW],
    );
  } finally {
    sqlite.close();
  }
  return path;
}

function preP1Org(): Database {
  const sqlite = new Database(':memory:');
  sqlite.exec(`
CREATE TABLE board_rules (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  actions TEXT NOT NULL DEFAULT '[]',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_by_user_id TEXT
);
CREATE TABLE issues (id TEXT PRIMARY KEY);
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
    `INSERT INTO board_rules (id, org_id, actions, enabled, created_by_user_id)
     VALUES ('rule-1', ?, '[]', 1, 'user-1')`,
    [ORG_ID],
  );
  sqlite.run(
    `INSERT INTO threads
       (id, org_id, title, kind, created_at, updated_at, last_read_at)
     VALUES ('read-thread', ?, 'Read', 'chat', ?, ?, ?),
            ('unread-thread', ?, 'Unread', 'chat', ?, ?, ?)`,
    [ORG_ID, NOW, NOW, NOW, ORG_ID, NOW, NOW, BEFORE],
  );
  sqlite.run(
    `INSERT INTO thread_participants
       (id, org_id, thread_id, provider, provider_user_id, display_name,
        first_seen_at, created_at, updated_at)
     VALUES ('p-app', ?, 'read-thread', 'app', 'user-1', 'Anna Petrova', ?, ?, ?),
            ('p-ext', ?, 'read-thread', 'telegram', 'tg-1', 'External', ?, ?, ?)`,
    [ORG_ID, NOW, NOW, NOW, ORG_ID, NOW, NOW, NOW],
  );
  return sqlite;
}

afterEach(() => {
  if (home.length > 0) {
    rmSync(home, { recursive: true, force: true });
    home = '';
  }
});

describe('0042 user actor seed', () => {
  test('seeds user actors before P4/P6 backfills and is idempotent', () => {
    const sqlite = preP1Org();
    try {
      const seeds = loadUserActorSeeds({ identityDbPath: identityDb }, ORG_ID);
      expect(seeds).toEqual([
        {
          refId: 'user-1',
          displayName: 'Anna Petrova',
          handle: 'anna-petrova',
          avatar: 'data:image/png;base64,avatar',
          color: 'red',
        },
      ]);

      runOrgMigration(
        {
          sqlite,
          orgId: ORG_ID,
          version: '0042_actors',
          knownVersions: ['0042_actors'],
          now: NOW,
        },
        () => applyActorsMigration(sqlite, ORG_ID, seeds),
      );
      runOrgMigration(
        {
          sqlite,
          orgId: ORG_ID,
          version: '0042_actors',
          knownVersions: ['0042_actors'],
          now: NOW,
        },
        () => applyActorsMigration(sqlite, ORG_ID, seeds),
      );
      applyActorsMigration(sqlite, ORG_ID, seeds);

      const actors = sqlite
        .query(
          `SELECT ref_id, kind, display_name, handle, avatar, color, status, listed
           FROM actors`,
        )
        .all() as Array<Record<string, unknown>>;
      expect(actors).toEqual([
        {
          ref_id: 'user-1',
          kind: 'user',
          display_name: 'Anna Petrova',
          handle: 'anna-petrova',
          avatar: 'data:image/png;base64,avatar',
          color: 'red',
          status: 'active',
          listed: 1,
        },
      ]);

      const ruleCounts = applyRuleTargetsMigration(sqlite);
      expect(ruleCounts.ruleAuthors).toBe(1);
      const rule = sqlite
        .query('SELECT created_by_actor_id FROM board_rules WHERE id = ?')
        .get('rule-1') as { created_by_actor_id: string | null };
      expect(rule.created_by_actor_id).toBe(
        (sqlite.query("SELECT id FROM actors WHERE ref_id = 'user-1'").get() as { id: string }).id,
      );

      const threadCounts = applyThreadsMigration(sqlite);
      expect(threadCounts.readStates).toBe(1);
      expect(threadCounts.foldedParticipants).toBe(1);
      expect(
        sqlite
          .query(
            `SELECT COUNT(*) AS count FROM thread_participants
             WHERE provider = 'app' AND provider_user_id = 'user-1'`,
          )
          .get(),
      ).toEqual({ count: 0 });
      expect(sqlite.query('SELECT COUNT(*) AS count FROM thread_members').get()).toEqual({
        count: 1,
      });
    } finally {
      sqlite.close();
    }
  });

  test('a missing identity database yields an empty seed', () => {
    expect(
      loadUserActorSeeds({ identityDbPath: () => join(tmpdir(), 'missing-identity.db') }, ORG_ID),
    ).toEqual([]);
  });
});
