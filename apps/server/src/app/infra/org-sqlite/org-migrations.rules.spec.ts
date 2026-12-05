import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyRuleTargetsMigration } from './org-migrations.rules.ts';
import { runOrgMigrations } from './org-migrations.ts';

const NOW = '2026-12-03T00:00:00.000Z';
let home = '';

function legacyDatabase(): string {
  home = mkdtempSync(join(tmpdir(), 'harnesys-rule-targets-migration-'));
  const path = join(home, 'org.db');
  const sqlite = new Database(path, { create: true });
  try {
    sqlite.exec(`
CREATE TABLE org_schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
);
INSERT INTO org_schema_migrations (version, applied_at)
VALUES ('0042_actors', '${NOW}'), ('0043_structure', '${NOW}'), ('0044_notifications', '${NOW}'),
       ('0045_assignments', '${NOW}'), ('0046_escalations', '${NOW}');
CREATE TABLE actors (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  ref_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE board_rules (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  actions TEXT NOT NULL DEFAULT '[]',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_by_user_id TEXT,
  created_by_actor_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE actor_writer (
  id TEXT PRIMARY KEY
);
`);
    sqlite.run(
      `INSERT INTO actors (id, org_id, kind, ref_id, display_name, status, created_at, updated_at)
       VALUES ('actor-agent-1', 'org-1', 'agent', 'agent-1', 'Coder', 'active', ?, ?),
              ('actor-user-1', 'org-1', 'user', 'user-1', 'Ada', 'active', ?, ?)`,
      [NOW, NOW, NOW, NOW],
    );
    const insert = sqlite.prepare(
      `INSERT INTO board_rules
         (id, org_id, actions, enabled, created_by_user_id, created_by_actor_id, created_at, updated_at)
       VALUES (?, 'org-1', ?, ?, ?, NULL, ?, ?)`,
    );
    insert.run(
      'rule-assign',
      JSON.stringify([
        { type: 'assign_agent', agentId: 'agent-1', executionProfileId: 'profile-1' },
      ]),
      1,
      'user-1',
      NOW,
      NOW,
    );
    insert.run(
      'rule-missing',
      JSON.stringify([{ type: 'assign_agent', agentId: 'agent-ghost' }]),
      1,
      null,
      NOW,
      NOW,
    );
    insert.run(
      'rule-mixed',
      JSON.stringify([
        { type: 'assign_agent', agentId: 'agent-ghost' },
        { type: 'notify_owner', text: 'review' },
      ]),
      1,
      null,
      NOW,
      NOW,
    );
    insert.run(
      'rule-notify',
      JSON.stringify([{ type: 'notify_owner', text: 'moved' }]),
      1,
      null,
      NOW,
      NOW,
    );
    insert.run(
      'rule-current',
      JSON.stringify([{ type: 'assign', target: { kind: 'actor', actorId: 'actor-user-1' } }]),
      1,
      null,
      NOW,
      NOW,
    );
    insert.run('rule-malformed', 'not-json', 1, null, NOW, NOW);
  } finally {
    sqlite.close();
  }
  return path;
}

function rowsOf<T>(sqlite: Database, sql: string, ...params: string[]): T[] {
  return sqlite.query(sql).all(...params) as T[];
}

afterEach(() => {
  if (home.length > 0) {
    rmSync(home, { recursive: true, force: true });
    home = '';
  }
});

describe('0047_rule_targets migration', () => {
  test('rewrites actions, drops missing actors, disables emptied rules and counts each case', () => {
    const path = legacyDatabase();
    const sqlite = new Database(path);
    try {
      const counts = applyRuleTargetsMigration(sqlite);
      expect(counts).toEqual({
        rules: 6,
        assignMigrated: 1,
        assignDropped: 2,
        notifyMigrated: 2,
        rulesDisabled: 1,
        malformed: 1,
        ruleAuthors: 1,
      });
      const rules = rowsOf<{ id: string; actions: string; enabled: number }>(
        sqlite,
        'SELECT id, actions, enabled FROM board_rules ORDER BY id',
      );
      const byId = new Map(rules.map((row) => [row.id, row]));
      expect(JSON.parse(byId.get('rule-assign')?.actions ?? '[]')).toEqual([
        {
          type: 'assign',
          target: { kind: 'actor', actorId: 'actor-agent-1' },
          executionProfileId: 'profile-1',
        },
      ]);
      expect(byId.get('rule-missing')?.enabled).toBe(0);
      expect(JSON.parse(byId.get('rule-missing')?.actions ?? '[]')).toEqual([]);
      expect(JSON.parse(byId.get('rule-mixed')?.actions ?? '[]')).toEqual([
        {
          type: 'notify',
          targets: [{ targetKind: 'org-role', role: 'owner' }],
          text: 'review',
        },
      ]);
      expect(byId.get('rule-mixed')?.enabled).toBe(1);
      expect(JSON.parse(byId.get('rule-notify')?.actions ?? '[]')).toEqual([
        {
          type: 'notify',
          targets: [{ targetKind: 'org-role', role: 'owner' }],
          text: 'moved',
        },
      ]);
      expect(byId.get('rule-malformed')?.actions).toBe('not-json');
      expect(
        rowsOf<{ created_by_actor_id: string | null }>(
          sqlite,
          "SELECT created_by_actor_id FROM board_rules WHERE id = 'rule-assign'",
        ),
      ).toEqual([{ created_by_actor_id: 'actor-user-1' }]);
    } finally {
      sqlite.close();
    }
  });

  test('runs through the ledger once and a second run is a no-op', () => {
    const path = legacyDatabase();
    const sqlite = new Database(path);
    try {
      runOrgMigrations(sqlite, 'org-1');
      expect(
        rowsOf<{ version: string }>(
          sqlite,
          `SELECT version FROM org_schema_migrations WHERE version = '0047_rule_targets'`,
        ),
      ).toHaveLength(1);
      expect(
        rowsOf<{ count: number }>(
          sqlite,
          `SELECT COUNT(*) AS count FROM board_rules WHERE actions LIKE '%notify_owner%'`,
        ),
      ).toEqual([{ count: 0 }]);
      const ledger = 'SELECT COUNT(*) AS count FROM org_schema_migrations';
      const applied = rowsOf<{ count: number }>(sqlite, ledger);
      expect(applied[0]?.count).toBeGreaterThan(5);
      runOrgMigrations(sqlite, 'org-1');
      expect(rowsOf<{ count: number }>(sqlite, ledger)).toEqual(applied);
    } finally {
      sqlite.close();
    }
  });
});
