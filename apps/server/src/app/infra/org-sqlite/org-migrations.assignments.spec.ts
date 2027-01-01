import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runOrgMigrations } from './org-migrations.ts';
import { ensureOrgSchema } from './org-sql-ensure.ts';

const NOW = '2026-12-03T00:00:00.000Z';

let home = '';

function legacyDatabase(): string {
  home = mkdtempSync(join(tmpdir(), 'harnesys-assignments-migration-'));
  const path = join(home, 'org.db');
  const sqlite = new Database(path, { create: true });
  try {
    sqlite.exec('PRAGMA foreign_keys = ON');
    sqlite.exec(`
CREATE TABLE org_schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
);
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
  updated_at TEXT NOT NULL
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
CREATE INDEX issues_org_idx ON issues(org_id, status_key);
CREATE INDEX issues_board_idx ON issues(board_id, status_key);
CREATE INDEX issues_assignee_idx ON issues(assignee_agent_id);
CREATE INDEX issues_parent_idx ON issues(parent_issue_id);
CREATE TABLE issue_comments (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  author_type TEXT NOT NULL,
  author_agent_id TEXT,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  author_actor_id TEXT
);
CREATE TABLE issue_dependencies (
  org_id TEXT NOT NULL,
  issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  depends_on_issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (issue_id, depends_on_issue_id)
);
CREATE TABLE issue_attachments (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  media_type TEXT NOT NULL,
  kind_media TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  path TEXT,
  source_id TEXT,
  source_path TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE issue_executions (
  id TEXT PRIMARY KEY,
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
`);
    sqlite.run(
      `INSERT INTO actors
         (id, org_id, kind, ref_id, display_name, handle, avatar, color, status, listed, created_at, updated_at)
       VALUES ('actor-agent-1', 'org-1', 'agent', 'agent-1', 'Coder', NULL, NULL, NULL, 'active', 1, ?, ?),
              ('actor-user-1', 'org-1', 'user', 'user-1', 'Ada', NULL, NULL, NULL, 'active', 1, ?, ?)`,
      [NOW, NOW, NOW, NOW],
    );
    sqlite.run(
      `INSERT INTO issue_boards (id, org_id, name, created_at, updated_at)
       VALUES ('board-1', 'org-1', 'Board', ?, ?)`,
      [NOW, NOW],
    );
    sqlite.run(
      `INSERT INTO issues
         (id, org_id, board_id, title, status_key, assignee_agent_id, labels, created_at, updated_at)
       VALUES ('issue-1', 'org-1', 'board-1', 'Mapped', 'todo', 'agent-1', '[]', ?, ?),
              ('issue-2', 'org-1', 'board-1', 'Ghost', 'todo', 'missing-agent', '[]', ?, ?),
              ('issue-3', 'org-1', 'board-1', 'Empty', 'todo', NULL, '[]', ?, ?)`,
      [NOW, NOW, NOW, NOW, NOW, NOW],
    );
    sqlite.run(
      `INSERT INTO issue_comments (id, org_id, issue_id, author_type, body, created_at)
       VALUES ('comment-1', 'org-1', 'issue-1', 'human', 'note', ?)`,
      [NOW],
    );
    sqlite.run(
      `INSERT INTO issue_dependencies (org_id, issue_id, depends_on_issue_id, type, created_at)
       VALUES ('org-1', 'issue-1', 'issue-3', 'blocks', ?)`,
      [NOW],
    );
    sqlite.run(
      `INSERT INTO board_rules
         (id, org_id, board_id, trigger_type, created_by_user_id, created_at, updated_at)
       VALUES ('rule-1', 'org-1', 'board-1', 'issue_created', 'user-1', ?, ?)`,
      [NOW, NOW],
    );
  } finally {
    sqlite.close();
  }
  return path;
}

function rowsOf<T>(sqlite: Database, sql: string, ...params: string[]): T[] {
  return sqlite.query(sql).all(...params) as T[];
}

function columnsOf(sqlite: Database, table: string): string[] {
  return rowsOf<{ name: string }>(sqlite, `PRAGMA table_info(${table})`).map((row) => row.name);
}

function backups(): string[] {
  return readdirSync(home).filter((name) => name.startsWith('org.db.bak-'));
}

afterEach(() => {
  if (home.length > 0) {
    rmSync(home, { recursive: true, force: true });
    home = '';
  }
});

describe('0045_assignments migration', () => {
  test('rebuilds issues, maps actors, writes one ledger row per legacy assignee and is a second-run no-op', () => {
    const path = legacyDatabase();
    const sqlite = new Database(path);
    try {
      sqlite.exec('PRAGMA foreign_keys = ON');
      runOrgMigrations(sqlite, 'org-1');

      expect(columnsOf(sqlite, 'issues')).not.toContain('assignee_agent_id');
      expect(columnsOf(sqlite, 'issues')).toEqual(
        expect.arrayContaining([
          'assignee_actor_id',
          'assigned_by_actor_id',
          'assigned_at',
          'created_by_actor_id',
        ]),
      );
      expect(columnsOf(sqlite, 'board_rules')).toContain('created_by_actor_id');
      expect(
        rowsOf<{ name: string }>(
          sqlite,
          "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'issues'",
        ).map((row) => row.name),
      ).toEqual(
        expect.arrayContaining([
          'issues_org_idx',
          'issues_board_idx',
          'issues_assignee_actor_idx',
          'issues_parent_idx',
        ]),
      );
      expect(
        rowsOf<{ name: string }>(
          sqlite,
          "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'issues_assignee_idx'",
        ),
      ).toEqual([]);

      expect(
        rowsOf<{
          id: string;
          assignee_actor_id: string | null;
          assigned_at: string | null;
          created_by_actor_id: string | null;
        }>(
          sqlite,
          'SELECT id, assignee_actor_id, assigned_at, created_by_actor_id FROM issues ORDER BY id',
        ),
      ).toEqual([
        {
          id: 'issue-1',
          assignee_actor_id: 'actor-agent-1',
          assigned_at: NOW,
          created_by_actor_id: null,
        },
        {
          id: 'issue-2',
          assignee_actor_id: null,
          assigned_at: null,
          created_by_actor_id: null,
        },
        {
          id: 'issue-3',
          assignee_actor_id: null,
          assigned_at: null,
          created_by_actor_id: null,
        },
      ]);
      expect(
        rowsOf<{ issue_id: string; to_actor_id: string | null; reason: string; note: string }>(
          sqlite,
          'SELECT issue_id, to_actor_id, reason, note FROM issue_assignments ORDER BY issue_id',
        ),
      ).toEqual([
        {
          issue_id: 'issue-1',
          to_actor_id: 'actor-agent-1',
          reason: 'manual',
          note: 'backfilled',
        },
      ]);
      expect(
        rowsOf<{ created_by_actor_id: string | null }>(
          sqlite,
          "SELECT created_by_actor_id FROM board_rules WHERE id = 'rule-1'",
        ),
      ).toEqual([{ created_by_actor_id: 'actor-user-1' }]);
      expect(rowsOf(sqlite, 'PRAGMA foreign_key_check')).toEqual([]);
      expect(
        rowsOf<{ version: string }>(
          sqlite,
          'SELECT version FROM org_schema_migrations ORDER BY version',
        ),
      ).toEqual([
        { version: '0042_actors' },
        { version: '0043_structure' },
        { version: '0044_notifications' },
        { version: '0045_assignments' },
        { version: '0046_escalations' },
        { version: '0047_rule_targets' },
        { version: '0048_threads' },
        { version: '0049_escalation_seed_state' },
        { version: '0050_queue_mentions' },
        { version: '0051_agent_ownership' },
        { version: '0052_graph_models' },
        { version: '0053_thread_issue_titles' },
        { version: '0054_thread_kinds' },
        { version: '0055_thread_origin' },
        { version: '0056_run_thread_locators' },
        { version: '0057_drop_delta_events' },
        { version: '0059_actor_last_seen' },
        { version: '0067_issue_reliability' },
        { version: '0071_issue_start_date' },
        { version: '0072_issue_hierarchy_types' },
        { version: '0073_issue_verdict' },
        { version: '0074_run_concurrency' },
        { version: '0075_model_concurrency_leases' },
        { version: '0076_model_concurrency_leases_owner' },
        { version: '0077_run_started_at' },
        { version: '0078_issue_execution_unique' },
        { version: '0080_provider_rate_limits' },
        { version: '0081_notification_delivery' },
        { version: '0082_notification_delivery_v2' },
        { version: '0083_eval_bench' },
        { version: '0084_eval_lab' },
        { version: '0085_eval_scorecards' },
        { version: '0086_eval_participant_runner_options' },
        { version: '0087_board_scripts' },
        { version: '0088_board_scripts_settlement' },
        { version: '0089_archive' },
        { version: '0090_archive_orphan_eval_threads' },
        { version: '0091_workflows' },
        { version: '0092_workflow_steps_pending_idempotency' },
        { version: '0093_sidebar_archive' },
        { version: '0094_prompts' },
        { version: '0095_memory_facts_promoted' },
        { version: '0096_memory_promoted_backfill' },
        { version: '0097_memory_triage_rubric_reset' },
        { version: '0098_feeds' },
        { version: '0099_feeds_user_prefs' },
        { version: '0100_thread_message_ratings' },
        { version: '0101_feeds_archive' },
        { version: '0102_partial_unique_indexes' },
        { version: '0104_thread_search_fts' },
        { version: '0105_prompt_skills' },
        { version: '0106_issue_search_fts' },
      ]);

      const backupsAfterFirst = backups();
      expect(backupsAfterFirst).toHaveLength(1);
      runOrgMigrations(sqlite, 'org-1');
      expect(backups()).toEqual(backupsAfterFirst);
      expect(rowsOf(sqlite, 'SELECT id FROM issue_assignments')).toHaveLength(1);
    } finally {
      sqlite.close();
    }
  });

  test('a fresh final schema runs 0045 without rebuild or backup', () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-assignments-fresh-'));
    const path = join(home, 'org.db');
    const sqlite = new Database(path, { create: true });
    try {
      sqlite.exec('PRAGMA foreign_keys = ON');
      ensureOrgSchema(
        (sql) => sqlite.exec(sql),
        (sql) => sqlite.query(sql).all() as { name: string }[],
        'org-1',
      );
      runOrgMigrations(sqlite, 'org-1');
      expect(columnsOf(sqlite, 'issues')).toContain('assignee_actor_id');
      expect(columnsOf(sqlite, 'issues')).not.toContain('assignee_agent_id');
      expect(
        rowsOf<{ version: string }>(
          sqlite,
          `SELECT version FROM org_schema_migrations WHERE version = '0045_assignments'`,
        ),
      ).toHaveLength(1);
      expect(rowsOf(sqlite, 'PRAGMA foreign_key_check')).toEqual([]);
      expect(backups()).toEqual([]);
      expect(existsSync(path)).toBe(true);
    } finally {
      sqlite.close();
    }
  });
});
