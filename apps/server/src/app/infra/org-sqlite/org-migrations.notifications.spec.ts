import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runOrgMigrations } from './org-migrations.ts';
import { ensureOrgSchema } from './org-sql-ensure.ts';

const NOW = '2026-12-03T00:00:00.000Z';

const EXPECTED_VERSIONS = [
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
];

let home = '';

function preP3Database(): string {
  home = mkdtempSync(join(tmpdir(), 'harnesys-notifications-migration-'));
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
VALUES ('0042_actors', '${NOW}'), ('0043_structure', '${NOW}');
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
CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  title TEXT NOT NULL,
  text TEXT NOT NULL,
  fields_json TEXT NOT NULL DEFAULT '[]',
  read_at TEXT,
  created_at TEXT NOT NULL,
  source_instance_id TEXT
);
CREATE INDEX notifications_org_idx ON notifications(org_id, created_at);
CREATE TABLE approvals (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT '',
  run_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  thread_id TEXT,
  interrupt_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  question TEXT NOT NULL,
  options TEXT NOT NULL,
  context TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending',
  decided_by TEXT,
  decided_at TEXT,
  decision_seq INTEGER NOT NULL DEFAULT 0,
  resume_state TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL
);
CREATE TABLE issue_comments (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  issue_id TEXT NOT NULL,
  author_type TEXT NOT NULL,
  author_agent_id TEXT,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`);
    sqlite.run(
      `INSERT INTO actors
         (id, org_id, kind, ref_id, display_name, handle, avatar, color, status, listed, created_at, updated_at)
       VALUES ('actor-agent-1', 'org-1', 'agent', 'agent-1', 'Coder', 'coder', NULL, NULL, 'active', 1, ?, ?)`,
      [NOW, NOW],
    );
    sqlite.run(
      `INSERT INTO notifications (id, org_id, channel, title, text, created_at)
       VALUES ('notice-1', 'org-1', 'inbox', 'Legacy notice', 'body', ?)`,
      [NOW],
    );
    sqlite.run(
      `INSERT INTO approvals
         (id, org_id, run_id, agent_id, interrupt_id, kind, question, options, created_at)
       VALUES ('approval-1', 'org-1', 'run-1', 'agent-1', 'ask-1', 'tool', 'Proceed?', '[]', ?)`,
      [NOW],
    );
    sqlite.run(
      `INSERT INTO issue_comments (id, org_id, issue_id, author_type, author_agent_id, body, created_at)
       VALUES ('comment-agent', 'org-1', 'issue-1', 'agent', 'agent-1', 'agent note', ?),
              ('comment-human', 'org-1', 'issue-1', 'human', NULL, 'human note', ?)`,
      [NOW, NOW],
    );
  } finally {
    sqlite.close();
  }
  return path;
}

function rowsOf<T>(sqlite: Database, sql: string): T[] {
  return sqlite.query(sql).all() as T[];
}

function columnsOf(sqlite: Database, table: string): string[] {
  return rowsOf<{ name: string }>(sqlite, `PRAGMA table_info(${table})`).map((row) => row.name);
}

afterEach(() => {
  if (home.length > 0) {
    rmSync(home, { recursive: true, force: true });
    home = '';
  }
});

describe('0044_notifications migration', () => {
  test('adds actor columns and indexes, backfills agent comment authors, and is a second-run no-op', () => {
    const path = preP3Database();
    const sqlite = new Database(path);
    try {
      sqlite.exec('PRAGMA foreign_keys = ON');
      runOrgMigrations(sqlite, 'org-1');

      expect(columnsOf(sqlite, 'notifications')).toEqual(
        expect.arrayContaining([
          'recipient_actor_id',
          'kind',
          'source_kind',
          'source_id',
          'dedupe_key',
          'delivered_at',
        ]),
      );
      expect(columnsOf(sqlite, 'approvals')).toEqual(
        expect.arrayContaining(['target_actor_id', 'decided_by_actor_id']),
      );
      expect(columnsOf(sqlite, 'issue_comments')).toContain('author_actor_id');
      expect(
        rowsOf<{ id: string; recipient_actor_id: string | null; kind: string }>(
          sqlite,
          'SELECT id, recipient_actor_id, kind FROM notifications',
        ),
      ).toEqual([{ id: 'notice-1', recipient_actor_id: null, kind: 'system' }]);
      expect(
        rowsOf<{ id: string; target_actor_id: string | null; decided_by_actor_id: string | null }>(
          sqlite,
          'SELECT id, target_actor_id, decided_by_actor_id FROM approvals',
        ),
      ).toEqual([{ id: 'approval-1', target_actor_id: null, decided_by_actor_id: null }]);
      expect(
        rowsOf<{ id: string; author_actor_id: string | null }>(
          sqlite,
          'SELECT id, author_actor_id FROM issue_comments ORDER BY id',
        ),
      ).toEqual([
        { id: 'comment-agent', author_actor_id: 'actor-agent-1' },
        { id: 'comment-human', author_actor_id: null },
      ]);
      expect(rowsOf(sqlite, 'PRAGMA foreign_key_check')).toEqual([]);
      expect(
        rowsOf<{ version: string }>(
          sqlite,
          'SELECT version FROM org_schema_migrations ORDER BY version',
        ),
      ).toEqual(EXPECTED_VERSIONS);

      const snapshot = rowsOf<{ id: string; author_actor_id: string | null }>(
        sqlite,
        'SELECT id, author_actor_id FROM issue_comments ORDER BY id',
      );
      runOrgMigrations(sqlite, 'org-1');
      expect(
        rowsOf<{ id: string; author_actor_id: string | null }>(
          sqlite,
          'SELECT id, author_actor_id FROM issue_comments ORDER BY id',
        ),
      ).toEqual(snapshot);
      expect(
        rowsOf<{ version: string }>(
          sqlite,
          'SELECT version FROM org_schema_migrations ORDER BY version',
        ),
      ).toEqual(EXPECTED_VERSIONS);
    } finally {
      sqlite.close();
    }
  });

  test('a fresh final schema runs 0044 without a backfill and stays foreign-key clean', () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-notifications-fresh-'));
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
      expect(columnsOf(sqlite, 'notifications')).toContain('recipient_actor_id');
      expect(
        rowsOf<{ version: string }>(
          sqlite,
          `SELECT version FROM org_schema_migrations WHERE version = '0044_notifications'`,
        ),
      ).toHaveLength(1);
      expect(rowsOf(sqlite, 'PRAGMA foreign_key_check')).toEqual([]);
    } finally {
      sqlite.close();
    }
  });
});
