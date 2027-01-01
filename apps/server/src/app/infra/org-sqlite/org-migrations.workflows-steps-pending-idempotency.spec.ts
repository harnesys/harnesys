import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { ORG_SQLITE_MIGRATION_VERSIONS, runOrgMigrations } from './org-migrations.ts';
import {
  applyWorkflowStepsPendingIdempotencyMigration,
  WORKFLOW_STEPS_PENDING_IDEMPOTENCY_MIGRATION_VERSION,
} from './org-migrations.workflows-steps-pending-idempotency.ts';
import { CREATE_WORKFLOWS_SQL } from './org-sql-workflows.ts';

const NOW = '2026-12-03T00:00:00.000Z';

interface ColumnInfo {
  cid: number;
  name: string;
  type: string;
  notnull: number;
  dflt_value: string | null;
  pk: number;
}

function columns(sqlite: Database, table: string): ColumnInfo[] {
  return sqlite.query(`PRAGMA table_info(${table})`).all() as ColumnInfo[];
}

function seedOldWorkflowData(sqlite: Database): void {
  sqlite.run(
    `INSERT INTO workflow_definitions
      (id, org_id, slug, name, description, tags_json, status, active_version_id, created_by,
       created_at, updated_at)
     VALUES ('def-1', 'org-1', 'audit', 'Audit', '', '[]', 'active', NULL, NULL, ?, ?)`,
    [NOW, NOW],
  );
  sqlite.run(
    `INSERT INTO workflow_versions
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
     VALUES ('run-1', 'org-1', 'def-1', 'ver-1', 'ui', 'running', ?)`,
    [NOW],
  );
  sqlite.run(
    `INSERT INTO workflow_steps
      (id, org_id, run_id, path_key, node_id, node_type, status, current_attempt, input_hash,
       input_json, output_json, artifact_refs_json, error_json, started_at, settled_at)
     VALUES ('step-old', 'org-1', 'run-1', 'root/agent:a', 'a', 'agent', 'running', 1, 'hash',
       '{"input":true}', NULL, '[]',
       '{"$pendingIdempotencyKey":"idem-existing","error":{"code":"transient"}}',
       ?, NULL)`,
    [NOW],
  );
}

describe('0092_workflow_steps_pending_idempotency', () => {
  test('is registered after 0091_workflows as the last SQLite migration version', () => {
    expect(WORKFLOW_STEPS_PENDING_IDEMPOTENCY_MIGRATION_VERSION).toBe(
      '0092_workflow_steps_pending_idempotency',
    );
    expect(ORG_SQLITE_MIGRATION_VERSIONS.slice(-14)).toEqual([
      '0092_workflow_steps_pending_idempotency',
      '0093_sidebar_archive',
      '0094_prompts',
      '0095_memory_facts_promoted',
      '0096_memory_promoted_backfill',
      '0097_memory_triage_rubric_reset',
      '0098_feeds',
      '0099_feeds_user_prefs',
      '0100_thread_message_ratings',
      '0101_feeds_archive',
      '0102_partial_unique_indexes',
      '0104_thread_search_fts',
      '0105_prompt_skills',
      '0106_issue_search_fts',
    ]);
  });

  test('upgrades a 0091 database, preserves workflow_steps rows and reads NULL pending keys', () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec('PRAGMA foreign_keys = ON');
      const oldSchemaSql = CREATE_WORKFLOWS_SQL.replace(
        /,\n {2}pending_idempotency_key TEXT(?=\n\);)/,
        '',
      );
      expect(oldSchemaSql).not.toContain('pending_idempotency_key');
      sqlite.exec(oldSchemaSql);
      expect(columns(sqlite, 'workflow_steps').map((column) => column.name)).not.toContain(
        'pending_idempotency_key',
      );

      sqlite.exec(`
CREATE TABLE org_schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
)
      `);
      const insertVersion = sqlite.prepare(
        'INSERT INTO org_schema_migrations (version, applied_at) VALUES (?, ?)',
      );
      for (const version of ORG_SQLITE_MIGRATION_VERSIONS) {
        if (version !== WORKFLOW_STEPS_PENDING_IDEMPOTENCY_MIGRATION_VERSION) {
          insertVersion.run(version, NOW);
        }
      }
      seedOldWorkflowData(sqlite);

      runOrgMigrations(sqlite, 'org-1');
      runOrgMigrations(sqlite, 'org-1');

      const stepColumns = columns(sqlite, 'workflow_steps');
      expect(stepColumns.at(-1)).toEqual({
        cid: stepColumns.length - 1,
        name: 'pending_idempotency_key',
        type: 'TEXT',
        notnull: 0,
        dflt_value: null,
        pk: 0,
      });
      expect(
        sqlite.query('SELECT version FROM org_schema_migrations ORDER BY version').all() as Array<{
          version: string;
        }>,
      ).toEqual(ORG_SQLITE_MIGRATION_VERSIONS.map((version) => ({ version })));

      expect(
        sqlite
          .query(
            `SELECT id, path_key, current_attempt, input_json, error_json, started_at,
                    pending_idempotency_key
             FROM workflow_steps WHERE id = 'step-old'`,
          )
          .get(),
      ).toEqual({
        id: 'step-old',
        path_key: 'root/agent:a',
        current_attempt: 1,
        input_json: '{"input":true}',
        error_json: '{"$pendingIdempotencyKey":"idem-existing","error":{"code":"transient"}}',
        started_at: NOW,
        pending_idempotency_key: null,
      });

      sqlite.run(
        `INSERT INTO workflow_steps
          (id, org_id, run_id, path_key, node_id, node_type, status, input_hash,
           pending_idempotency_key)
         VALUES ('step-new', 'org-1', 'run-1', 'root/agent:b', 'b', 'agent', 'running', 'h',
           'idem-new')`,
      );
      sqlite.run(
        `INSERT INTO workflow_steps
          (id, org_id, run_id, path_key, node_id, node_type, status, input_hash)
         VALUES ('step-null', 'org-1', 'run-1', 'root/agent:c', 'c', 'agent', 'running', 'h')`,
      );
      expect(
        sqlite
          .query(
            `SELECT id, pending_idempotency_key FROM workflow_steps
             WHERE id IN ('step-new', 'step-null') ORDER BY id`,
          )
          .all(),
      ).toEqual([
        { id: 'step-new', pending_idempotency_key: 'idem-new' },
        { id: 'step-null', pending_idempotency_key: null },
      ]);
    } finally {
      sqlite.close();
    }
  });

  test('is idempotent and a no-op when workflow_steps is absent', () => {
    const empty = new Database(':memory:');
    try {
      expect(() => applyWorkflowStepsPendingIdempotencyMigration(empty)).not.toThrow();
    } finally {
      empty.close();
    }

    const sqlite = new Database(':memory:');
    try {
      sqlite.exec('CREATE TABLE workflow_steps (id TEXT PRIMARY KEY, settled_at TEXT)');
      sqlite.run(`INSERT INTO workflow_steps (id, settled_at) VALUES ('step-1', ?)`, [NOW]);
      applyWorkflowStepsPendingIdempotencyMigration(sqlite);
      applyWorkflowStepsPendingIdempotencyMigration(sqlite);
      expect(columns(sqlite, 'workflow_steps').map((column) => column.name)).toEqual([
        'id',
        'settled_at',
        'pending_idempotency_key',
      ]);
      expect(sqlite.query('SELECT id, pending_idempotency_key FROM workflow_steps').all()).toEqual([
        { id: 'step-1', pending_idempotency_key: null },
      ]);
    } finally {
      sqlite.close();
    }
  });
});
