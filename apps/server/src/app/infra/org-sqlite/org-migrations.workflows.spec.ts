import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { WORKFLOW_PARITY_TABLES } from '../persistence/postgres/postgres-workflows-parity.fixtures.ts';
import { ORG_SQLITE_MIGRATION_VERSIONS, runOrgMigrations } from './org-migrations.ts';
import {
  applyWorkflowsMigration,
  WORKFLOWS_MIGRATION_VERSION,
} from './org-migrations.workflows.ts';
import { ensureOrgSchema } from './org-sql-ensure.ts';
import { CREATE_WORKFLOWS_SQL } from './org-sql-workflows.ts';

const NOW = '2026-12-03T00:00:00.000Z';

interface IndexRow {
  name: string;
  unique: number;
}

function columns(sqlite: Database, table: string): string[] {
  return (sqlite.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(
    (row) => row.name,
  );
}

function indexes(sqlite: Database, table: string): IndexRow[] {
  return sqlite.query(`PRAGMA index_list('${table}')`).all() as IndexRow[];
}

function tableExists(sqlite: Database, table: string): boolean {
  return (
    sqlite.query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`).get(table) !==
    null
  );
}

function seedRun(sqlite: Database, runId = 'run-1'): void {
  sqlite.run(
    `INSERT OR IGNORE INTO workflow_definitions
      (id, org_id, slug, name, description, tags_json, status, active_version_id, created_by,
       created_at, updated_at)
     VALUES ('def-1', 'org-1', 'audit', 'Audit', '', '[]', 'active', NULL, NULL, ?, ?)`,
    [NOW, NOW],
  );
  sqlite.run(
    `INSERT OR IGNORE INTO workflow_versions
      (id, org_id, definition_id, version_number, status, spec_json, input_schema_json,
       output_schema_json, capabilities_json, content_hash, change_note, published_at,
       published_by, created_at)
     VALUES ('ver-1', 'org-1', 'def-1', 1, 'published', '{}', '{}', '{}', '{}', 'hash', NULL, ?,
       NULL, ?)`,
    [NOW, NOW],
  );
  sqlite.run(
    `INSERT INTO workflow_runs
      (id, org_id, definition_id, version_id, origin, status, created_at)
     VALUES (?, 'org-1', 'def-1', 'ver-1', 'ui', 'queued', ?)`,
    [runId, NOW],
  );
}

describe('0091_workflows', () => {
  test('is the last SQLite migration version', () => {
    expect(WORKFLOWS_MIGRATION_VERSION).toBe('0091_workflows');
    expect(ORG_SQLITE_MIGRATION_VERSIONS.at(-1)).toBe('0092_workflow_steps_pending_idempotency');
  });

  test('creates all workflow tables, columns and indexes idempotently', () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec('PRAGMA foreign_keys = ON');
      applyWorkflowsMigration(sqlite);
      for (const [table, expected] of Object.entries(WORKFLOW_PARITY_TABLES)) {
        expect(tableExists(sqlite, table), table).toBe(true);
        expect(columns(sqlite, table), table).toEqual([...expected]);
      }

      expect(indexes(sqlite, 'workflow_definitions')).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'workflow_definitions_org_slug_unique', unique: 1 }),
          expect.objectContaining({ name: 'workflow_definitions_org_updated_idx', unique: 0 }),
        ]),
      );
      expect(indexes(sqlite, 'workflow_runs')).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'workflow_runs_org_idempotency_key_unique', unique: 1 }),
          expect.objectContaining({ name: 'workflow_runs_org_status_idx', unique: 0 }),
        ]),
      );
      expect(indexes(sqlite, 'workflow_steps')).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'workflow_steps_run_path_unique', unique: 1 }),
        ]),
      );
      expect(indexes(sqlite, 'workflow_step_attempts')).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: 'workflow_step_attempts_step_attempt_unique',
            unique: 1,
          }),
        ]),
      );
      expect(indexes(sqlite, 'workflow_events')).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'workflow_events_run_seq_unique', unique: 1 }),
        ]),
      );
      expect(indexes(sqlite, 'issue_workflow_runs')).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: 'issue_workflow_runs_org_idempotency_key_unique',
            unique: 1,
          }),
          expect.objectContaining({ name: 'issue_workflow_runs_active_step_unique', unique: 1 }),
          expect.objectContaining({ name: 'issue_workflow_runs_unhandled_idx', unique: 0 }),
        ]),
      );

      seedRun(sqlite);
      sqlite.run(
        `INSERT INTO workflow_templates
          (id, org_id, name, description, tags_json, spec_json, created_by, created_at, updated_at)
         VALUES ('tpl-1', 'org-1', 'Tpl', '', '[]', '{}', NULL, ?, ?)`,
        [NOW, NOW],
      );
      sqlite.run(
        `INSERT INTO workflow_steps
          (id, org_id, run_id, path_key, node_id, node_type, status, input_hash)
         VALUES ('step-1', 'org-1', 'run-1', 'root/agent:a', 'a', 'agent', 'running', 'hash')`,
      );
      expect(() => applyWorkflowsMigration(sqlite)).not.toThrow();
      expect(() => sqlite.exec(CREATE_WORKFLOWS_SQL)).not.toThrow();
    } finally {
      sqlite.close();
    }
  });

  test('enforces workflow uniqueness, partial idempotency and cascades from runs', () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec('PRAGMA foreign_keys = ON');
      applyWorkflowsMigration(sqlite);
      seedRun(sqlite, 'run-1');
      seedRun(sqlite, 'run-2');

      expect(() =>
        sqlite.run(
          `INSERT INTO workflow_definitions
            (id, org_id, slug, name, status, created_at, updated_at)
           VALUES ('def-dup', 'org-1', 'audit', 'Duplicate', 'active', ?, ?)`,
          [NOW, NOW],
        ),
      ).toThrow();
      expect(() =>
        sqlite.run(
          `INSERT INTO workflow_versions
            (id, org_id, definition_id, version_number, status, spec_json, content_hash, created_at)
           VALUES ('ver-dup', 'org-1', 'def-1', 1, 'draft', '{}', 'h', ?)`,
          [NOW],
        ),
      ).toThrow();

      // nullable idempotency keys are not constrained; equal non-null keys are unique per org
      sqlite.run(`UPDATE workflow_runs SET idempotency_key = 'idem-1' WHERE id = 'run-1'`);
      expect(() =>
        sqlite.run(`UPDATE workflow_runs SET idempotency_key = 'idem-1' WHERE id = 'run-2'`),
      ).toThrow();

      sqlite.run(
        `INSERT INTO workflow_steps
          (id, org_id, run_id, path_key, node_id, node_type, status, input_hash)
         VALUES ('step-1', 'org-1', 'run-1', 'root/agent:a', 'a', 'agent', 'running', 'h')`,
      );
      expect(() =>
        sqlite.run(
          `INSERT INTO workflow_steps
            (id, org_id, run_id, path_key, node_id, node_type, status, input_hash)
           VALUES ('step-dup', 'org-1', 'run-1', 'root/agent:a', 'a', 'agent', 'running', 'h')`,
        ),
      ).toThrow();
      sqlite.run(
        `INSERT INTO workflow_step_attempts
          (id, org_id, step_id, attempt, status, started_at)
         VALUES ('att-1', 'org-1', 'step-1', 1, 'running', ?)`,
        [NOW],
      );
      expect(() =>
        sqlite.run(
          `INSERT INTO workflow_step_attempts
            (id, org_id, step_id, attempt, status, started_at)
           VALUES ('att-dup', 'org-1', 'step-1', 1, 'running', ?)`,
          [NOW],
        ),
      ).toThrow();
      sqlite.run(
        `INSERT INTO workflow_run_amendments
          (id, org_id, run_id, base_version_id, derived_spec_json, created_at)
         VALUES ('amd-1', 'org-1', 'run-1', 'ver-1', '{}', ?)`,
        [NOW],
      );
      sqlite.run(
        `INSERT INTO workflow_human_tasks
          (id, org_id, run_id, step_id, kind, payload_json, status, created_at)
         VALUES ('human-1', 'org-1', 'run-1', 'step-1', 'approval', '{}', 'pending', ?)`,
        [NOW],
      );
      sqlite.run(
        `INSERT INTO workflow_artifacts
          (id, org_id, run_id, step_id, storage_ref, bytes, content_type, retention, created_at)
         VALUES ('art-1', 'org-1', 'run-1', 'step-1', 'ref', 10, 'text/plain', 'ephemeral', ?)`,
        [NOW],
      );
      sqlite.run(
        `INSERT INTO workflow_events
          (id, org_id, run_id, seq, type, payload_json, created_at)
         VALUES ('evt-1', 'org-1', 'run-1', 1, 'run.queued', '{}', ?)`,
        [NOW],
      );
      expect(() =>
        sqlite.run(
          `INSERT INTO workflow_events
            (id, org_id, run_id, seq, type, payload_json, created_at)
           VALUES ('evt-dup', 'org-1', 'run-1', 1, 'run.queued', '{}', ?)`,
          [NOW],
        ),
      ).toThrow();

      sqlite.run(
        `INSERT INTO issue_workflow_runs
          (id, org_id, board_id, issue_id, step, workflow_id, workflow_version_id, run_id,
           phase, requested_status, status, idempotency_key, created_at, updated_at)
         VALUES ('iwr-1', 'org-1', 'board-1', 'issue-1', 'gate', 'def-1', 'ver-1', 'run-1',
           'gate', 'done', 'running', 'iwr-idem-1', ?, ?)`,
        [NOW, NOW],
      );
      expect(() =>
        sqlite.run(
          `INSERT INTO issue_workflow_runs
            (id, org_id, board_id, issue_id, step, workflow_id, workflow_version_id, run_id,
             phase, requested_status, status, idempotency_key, created_at, updated_at)
           VALUES ('iwr-dup', 'org-1', 'board-1', 'issue-1', 'gate', 'def-1', 'ver-1', 'run-1',
             'gate', 'done', 'running', 'iwr-idem-2', ?, ?)`,
          [NOW, NOW],
        ),
      ).toThrow();

      sqlite.run(`DELETE FROM workflow_runs WHERE id = 'run-1'`);
      expect(sqlite.query('SELECT id FROM workflow_steps').all()).toEqual([]);
      expect(sqlite.query('SELECT id FROM workflow_step_attempts').all()).toEqual([]);
      expect(sqlite.query('SELECT id FROM workflow_run_amendments').all()).toEqual([]);
      expect(sqlite.query('SELECT id FROM workflow_human_tasks').all()).toEqual([]);
      expect(sqlite.query('SELECT id FROM workflow_artifacts').all()).toEqual([]);
      expect(sqlite.query('SELECT id FROM workflow_events').all()).toEqual([]);
      expect(sqlite.query('SELECT id FROM workflow_runs').all()).toEqual([{ id: 'run-2' }]);
    } finally {
      sqlite.close();
    }
  });

  test('fresh org schema creates the workflow tables and upgrades from 0090', () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec('PRAGMA foreign_keys = ON');
      ensureOrgSchema(
        (sql) => sqlite.exec(sql),
        (sql) => sqlite.query(sql).all() as { name: string }[],
        'org-1',
      );
      runOrgMigrations(sqlite, 'org-1');
      for (const table of Object.keys(WORKFLOW_PARITY_TABLES)) {
        expect(tableExists(sqlite, table), table).toBe(true);
      }
      expect(sqlite.query('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(
        sqlite
          .query(`SELECT version FROM org_schema_migrations WHERE version = ?`)
          .all(WORKFLOWS_MIGRATION_VERSION),
      ).toEqual([{ version: WORKFLOWS_MIGRATION_VERSION }]);
    } finally {
      sqlite.close();
    }
  });
});
