import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely';
import { OrgBackupInvalidException } from '../../domain/org/org.error.ts';
import { ORG_SQLITE_MIGRATION_VERSIONS, runOrgMigrations } from '../org-sqlite/org-migrations.ts';
import { ensureOrgSchema } from '../org-sqlite/org-sql-ensure.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { assertNoDroppedTables, inMemoryArtifactCatalog } from './org-artifact-validation.ts';
import { writeOrgArtifact } from './org-artifact-writer.ts';
import { loadSqliteArtifactCatalog } from './org-sqlite-catalog.ts';
import { planOrgTransfer } from './org-transfer-plan.ts';

const PREVIOUSLY_MISSING_ORG_TABLES = [
  'agent_owner_backfill_state',
  'eval_benches',
  'eval_events',
  'eval_participants',
  'eval_promotions',
  'eval_runs',
  'eval_scorecards',
  'eval_scores',
  'eval_suite_versions',
  'eval_suites',
  'eval_trial_artifacts',
  'eval_trials',
  'eval_variants',
  'feed_attachments',
  'feed_entries',
  'feed_items',
  'feed_reads',
  'feed_user_prefs',
  'feeds',
  'prompts',
  'team_bootstrap_runs',
  'thread_message_ratings',
] as const;

const NON_ORG_TABLES = [
  'users',
  'memberships',
  'sessions',
  'consumed_refreshes',
  'login_attempts',
  'user_invites',
  'identity_audit',
  'identity_links',
  'identity_link_codes',
  'identity_singleton',
  'presets',
  'eula_consents',
  'plugin_registries',
  'plugin_catalog_entries',
  'source_path_owners',
] as const;

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

interface FakePgFixture {
  readonly executor: Kysely<OrgDB>;
}

function createFakePostgresOrgExecutor(
  rowsByTable: Readonly<Record<string, ReadonlyArray<Record<string, unknown>>>>,
): FakePgFixture {
  const catalog = inMemoryArtifactCatalog();
  const orgScopedTables = [...catalog.entries()]
    .filter(([name, meta]) => name !== 'orgs' && meta.columns.includes('org_id'))
    .map(([name]) => name);

  const columnRows = [...catalog.entries()].flatMap(([tableName, meta]) =>
    meta.columns.map((columnName) => ({
      table_name: tableName,
      column_name: columnName,
      data_type: 'text',
      is_nullable: 'YES',
      is_generated: 'NEVER',
      column_default: null,
    })),
  );

  const connection = {
    executeQuery: async <R>(compiled: { sql: string }) => {
      const text = compiled.sql;
      if (text.includes("column_name = 'org_id'")) {
        return { rows: orgScopedTables.map((table_name) => ({ table_name })) as R[] };
      }
      if (text.includes("table_name = 'orgs'")) {
        return { rows: [{ table_name: 'orgs' }] as R[] };
      }
      if (text.includes('FROM information_schema.columns')) {
        return { rows: columnRows as R[] };
      }
      if (text.includes('FROM pg_constraint')) {
        return { rows: [] as R[] };
      }
      const selectMatch = /SELECT \* FROM "([^"]+)"/i.exec(text);
      if (selectMatch !== null) {
        const table = selectMatch[1] ?? '';
        return { rows: [...(rowsByTable[table] ?? [])] as R[] };
      }
      return { rows: [] as R[] };
    },
    streamQuery: async function* <R>(): AsyncIterableIterator<{ rows: R[] }> {},
  };

  const executor = new Kysely<OrgDB>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => ({
        init: async () => undefined,
        acquireConnection: async () => connection,
        beginTransaction: async () => undefined,
        commitTransaction: async () => undefined,
        rollbackTransaction: async () => undefined,
        releaseConnection: async () => undefined,
        destroy: async () => undefined,
      }),
      createIntrospector: (db) => new PostgresIntrospector(db),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
  });
  return { executor };
}

describe('org artifact catalog and migration parity', () => {
  test('inMemoryArtifactCatalog includes all 22 migration-created org tables and org_schema_migrations, excluding identity/machine tables', () => {
    const catalog = inMemoryArtifactCatalog();

    for (const table of PREVIOUSLY_MISSING_ORG_TABLES) {
      expect(catalog.has(table), `missing org table ${table}`).toBe(true);
    }
    expect(catalog.has('org_schema_migrations')).toBe(true);

    for (const table of NON_ORG_TABLES) {
      expect(catalog.has(table), `must not include non-org table ${table}`).toBe(false);
    }
  });

  test('writeOrgArtifact exports all migration-created tables and preserves org_schema_migrations', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'harnesys-org-artifact-p14-'));
    dirs.push(dir);
    const outPath = join(dir, 'org.db');
    const orgId = 'org-export-test';
    const now = '2026-12-28T12:00:00.000Z';

    const { executor } = createFakePostgresOrgExecutor({
      orgs: [{ id: orgId, name: 'Export Org', created_at: now, updated_at: now }],
      feeds: [
        {
          org_id: orgId,
          id: 'feed-1',
          name: 'Updates',
          description: '',
          icon: 'rss',
          color: null,
          visibility: 'org',
          owner_actor_id: null,
          rules_json: '{}',
          archived_at: null,
          created_at: now,
          updated_at: now,
        },
      ],
      prompts: [
        {
          org_id: orgId,
          id: 'prompt-1',
          name: 'Review',
          description: 'Review prompt',
          scope: 'org',
          agent_ids_json: '[]',
          skills_json: '[]',
          created_at: now,
          updated_at: now,
        },
      ],
      eval_benches: [
        {
          org_id: orgId,
          id: 'bench-1',
          title: 'Bench',
          prompt: 'Test',
          status: 'draft',
          next_event_seq: 0,
          verdict_outcome: 'pending',
          verdict_winner_participant_id: null,
          verdict_notes: '',
          verdict_updated_at: null,
          created_by_user_id: 'user-1',
          created_at: now,
          updated_at: now,
          completed_at: null,
          repeat_count: 1,
          suite_snapshot_json: null,
          options_json: '{}',
          budget_json: '{}',
          origin_kind: 'user',
          origin_agent_id: null,
          origin_thread_id: null,
          origin_run_id: null,
          iteration_of_bench_id: null,
          started_at: null,
          deadline_at: null,
          cost_cap_unverified: 0,
          archived_at: null,
        },
      ],
      team_bootstrap_runs: [
        {
          id: 'boot-1',
          org_id: orgId,
          status: 'done',
          detail: null,
          created_at: now,
          finished_at: now,
        },
      ],
      agent_owner_backfill_state: [
        {
          org_id: orgId,
          status: 'applied',
          reason: null,
          active_people: 1,
          owner_candidates: 1,
          updated_agents: 0,
          decided_at: now,
        },
      ],
    });

    const report = await writeOrgArtifact(executor, orgId, outPath);
    const exportedTables = new Set(report.tables.map((entry) => entry.table));

    expect(exportedTables.has('feeds')).toBe(true);
    expect(exportedTables.has('prompts')).toBe(true);
    expect(exportedTables.has('eval_benches')).toBe(true);
    expect(exportedTables.has('team_bootstrap_runs')).toBe(true);
    expect(exportedTables.has('agent_owner_backfill_state')).toBe(true);

    const reopened = new Database(outPath);
    try {
      const catalog = loadSqliteArtifactCatalog(reopened);
      for (const table of PREVIOUSLY_MISSING_ORG_TABLES) {
        expect(catalog.has(table), `artifact missing table ${table}`).toBe(true);
      }

      const applied = (
        reopened
          .query('SELECT version FROM org_schema_migrations ORDER BY version')
          .all() as Array<{
          version: string;
        }>
      ).map((row) => row.version);
      expect(applied).toEqual([...ORG_SQLITE_MIGRATION_VERSIONS]);

      // Re-running migrations on the reopened artifact must be a clean no-op
      runOrgMigrations(reopened, orgId, []);
      expect(reopened.query('SELECT name FROM feeds WHERE id = ?').get('feed-1')).toEqual({
        name: 'Updates',
      });
      expect(reopened.query('SELECT name FROM prompts WHERE id = ?').get('prompt-1')).toEqual({
        name: 'Review',
      });
      expect(reopened.query('SELECT title FROM eval_benches WHERE id = ?').get('bench-1')).toEqual({
        title: 'Bench',
      });
    } finally {
      reopened.close();
    }
  });

  test('assertNoDroppedTables allows org_schema_migrations rows but still rejects non-empty legacy tables', () => {
    const db = new Database(':memory:');
    try {
      ensureOrgSchema(
        (statement) => db.exec(statement),
        (statement) => db.query(statement).all() as Array<{ name: string }>,
        'org-1',
      );
      runOrgMigrations(db, 'org-1', []);
      const sqlite = loadSqliteArtifactCatalog(db);
      const plan = planOrgTransfer(new Map(), sqlite);

      expect(() => assertNoDroppedTables(db, plan)).not.toThrow();

      db.run(
        `INSERT INTO addons (id, org_id, version, title, root, entry, state, created_at, updated_at)
         VALUES ('a-1', 'org-1', '1.0.0', 'legacy', '/tmp/a', 'index.js', 'installed', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
      );
      expect(() => assertNoDroppedTables(db, plan)).toThrow(OrgBackupInvalidException);
    } finally {
      db.close();
    }
  });
});
