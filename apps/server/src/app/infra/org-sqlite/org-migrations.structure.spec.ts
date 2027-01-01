import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runOrgMigrations } from './org-migrations.ts';
import { ensureOrgSchema } from './org-sql-ensure.ts';

const LEGACY_TIME = '2026-01-01T00:00:00.000Z';

let home = '';

function legacyDatabase(): string {
  home = mkdtempSync(join(tmpdir(), 'harnesys-structure-migration-'));
  const path = join(home, 'org.db');
  const sqlite = new Database(path, { create: true });
  try {
    sqlite.exec('PRAGMA foreign_keys = ON');
    sqlite.exec(`
CREATE TABLE departments (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  parent_id TEXT,
  lead_agent_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE agents (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  instructions TEXT NOT NULL,
  model TEXT NOT NULL,
  config TEXT NOT NULL DEFAULT '{}',
  budget_usd_daily REAL,
  level TEXT NOT NULL DEFAULT 'top',
  parent_id TEXT,
  department_id TEXT,
  placement TEXT NOT NULL DEFAULT '{"prefer":"any"}',
  execution_profile_id TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE issue_boards (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '#6366f1',
  icon TEXT NOT NULL DEFAULT 'kanban-square',
  status TEXT NOT NULL DEFAULT 'active',
  archived_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`);
    sqlite.run(
      `INSERT INTO departments (id, org_id, name, parent_id, lead_agent_id, created_at, updated_at)
       VALUES ('dep-a', 'org-1', 'Alpha', NULL, 'agent-1', ?, ?),
              ('dep-b', 'org-1', 'Beta', NULL, 'agent-2', ?, ?),
              ('dep-ghost', 'org-1', 'Ghost', NULL, 'missing-agent', ?, ?)`,
      [LEGACY_TIME, LEGACY_TIME, LEGACY_TIME, LEGACY_TIME, LEGACY_TIME, LEGACY_TIME],
    );
    sqlite.run(
      `INSERT INTO agents
         (id, org_id, name, role, instructions, model, config, level, parent_id, department_id, status, created_at, updated_at)
       VALUES ('agent-1', 'org-1', 'Alpha Lead', 'dev', '', 'model-1', '{"color":"#ff0000"}', 'top', NULL, 'dep-a', 'archived', ?, ?),
              ('agent-2', 'org-1', 'Beta Lead', 'dev', '', 'model-1', '{}', 'top', NULL, 'dep-b', 'active', ?, ?),
              ('agent-3', 'org-1', 'Gamma Helper', 'dev', '', 'model-1', '{}', 'delegate', 'agent-1', 'dep-a', 'active', ?, ?),
              ('agent-4', 'org-1', 'Delta Dangling', 'dev', '', 'model-1', '{}', 'top', NULL, 'dep-missing', 'active', ?, ?)`,
      [
        LEGACY_TIME,
        LEGACY_TIME,
        LEGACY_TIME,
        LEGACY_TIME,
        LEGACY_TIME,
        LEGACY_TIME,
        LEGACY_TIME,
        LEGACY_TIME,
      ],
    );
    sqlite.run(
      `INSERT INTO issue_boards (id, org_id, name, created_at, updated_at)
       VALUES ('board-1', 'org-1', 'Board', ?, ?)`,
      [LEGACY_TIME, LEGACY_TIME],
    );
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

describe('0043_structure migration', () => {
  test('backfills actors and memberships, drops legacy columns, and is a second-run no-op', () => {
    const path = legacyDatabase();
    const sqlite = new Database(path);
    try {
      sqlite.exec('PRAGMA foreign_keys = ON');
      runOrgMigrations(sqlite, 'org-1');
      const actors = rowsOf<{
        id: string;
        ref_id: string;
        status: string;
        listed: number;
        color: string | null;
      }>(sqlite, 'SELECT id, ref_id, status, listed, color FROM actors ORDER BY ref_id');
      expect(actors).toHaveLength(4);
      expect(actors[0]).toMatchObject({
        ref_id: 'agent-1',
        status: 'inactive',
        listed: 1,
        color: '#ff0000',
      });
      expect(actors[2]).toMatchObject({ ref_id: 'agent-3', listed: 0 });

      const members = rowsOf<{
        department_id: string;
        actor_ref: string;
        role: string;
        is_primary: number;
      }>(
        sqlite,
        `SELECT m.department_id, a.ref_id AS actor_ref, m.role, m.is_primary
         FROM department_members m
         JOIN actors a ON a.id = m.actor_id
         ORDER BY m.department_id, CASE m.role WHEN 'lead' THEN 0 ELSE 1 END, a.ref_id`,
      );
      expect(members).toEqual([
        { department_id: 'dep-a', actor_ref: 'agent-1', role: 'lead', is_primary: 1 },
        { department_id: 'dep-a', actor_ref: 'agent-3', role: 'member', is_primary: 1 },
        { department_id: 'dep-b', actor_ref: 'agent-2', role: 'lead', is_primary: 1 },
      ]);

      expect(
        rowsOf<{ department_id: string }>(
          sqlite,
          `SELECT department_id FROM department_members WHERE role = 'lead'
           GROUP BY department_id HAVING COUNT(*) > 1`,
        ),
      ).toEqual([]);
      expect(
        rowsOf<{ actor_id: string }>(
          sqlite,
          `SELECT actor_id FROM department_members WHERE is_primary = 1
           GROUP BY actor_id HAVING COUNT(*) > 1`,
        ),
      ).toEqual([]);

      expect(tableColumns(sqlite, 'departments')).not.toContain('lead_agent_id');
      expect(tableColumns(sqlite, 'agents')).not.toContain('department_id');
      expect(tableColumns(sqlite, 'agents')).toContain('owner_actor_id');
      expect(tableColumns(sqlite, 'issue_boards')).toContain('department_id');
      expect(rowsOf(sqlite, 'PRAGMA foreign_key_check')).toEqual([]);

      const backupsAfterFirst = backups();
      expect(backupsAfterFirst.length).toBeGreaterThan(0);

      runOrgMigrations(sqlite, 'org-1');
      expect(rowsOf(sqlite, 'SELECT id FROM actors')).toHaveLength(4);
      expect(rowsOf(sqlite, 'SELECT actor_id FROM department_members')).toHaveLength(3);
      expect(backups()).toEqual(backupsAfterFirst);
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
    } finally {
      sqlite.close();
    }
  });

  test('fresh final schema runs 0043 without backfill or backup', () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-structure-fresh-'));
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
      expect(rowsOf(sqlite, 'SELECT actor_id FROM department_members')).toEqual([]);
      expect(rowsOf(sqlite, 'PRAGMA foreign_key_check')).toEqual([]);
      expect(backups()).toEqual([]);
      expect(tableColumns(sqlite, 'departments')).toContain('kind');
      expect(tableColumns(sqlite, 'departments')).toContain('description');
    } finally {
      sqlite.close();
    }
  });
});

function tableColumns(sqlite: Database, table: string): string[] {
  return rowsOf<{ name: string }>(sqlite, `PRAGMA table_info(${table})`).map((row) => row.name);
}

function backups(): string[] {
  return readdirSync(home)
    .filter((name) => name.startsWith('org.db.bak-'))
    .sort();
}
