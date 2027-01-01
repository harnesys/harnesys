import { describe, expect, test } from 'bun:test';
import { inMemoryArtifactCatalog } from '../../org-snapshot/org-artifact-validation.ts';
import {
  canonicalUniqueSignature,
  loadIdentityPostgresSnapshot,
  loadIdentitySqliteSnapshot,
  loadMachinePostgresSnapshot,
  loadMachineSqliteSnapshot,
  loadOrgPostgresSnapshot,
  loadOrgSqliteSnapshot,
  parsePostgresStatements,
  type SchemaSnapshot,
} from './sqlite-postgres-schema-parity.fixture.ts';

const INTENTIONAL_SQLITE_ONLY_ORG_TABLES = [
  'addons',
  'integration_events',
  'integration_oauth_sessions',
  'integrations',
  'org_schema_migrations',
] as const;

const INTENTIONAL_POSTGRES_ONLY_ORG_TABLES = [
  'knowledge_vectors',
  'model_quota_reservations',
] as const;

const INTENTIONAL_POSTGRES_ONLY_ORG_COLUMNS: Record<string, string[]> = {
  invites: ['org_id'],
  issues: ['search_vector'],
  knowledge_chunks: ['search_vector'],
  model_quota_windows: ['org_id'],
  node_commands: ['org_id'],
  nodes: ['org_id'],
  pending_placements: ['org_id'],
  pending_run_events: ['org_id'],
  run_events: ['search_vector'],
};

const INTENTIONAL_SQLITE_ONLY_UNIQUE_NAMES = new Set([
  'addon_trigger_deferred_posts_identity',
  'addon_trigger_fires_identity',
  'addon_trigger_instances_identity',
  'addon_trigger_pending_posts_identity',
  'addon_trigger_script_runs_identity',
]);

function sorted(values: Iterable<string>): string[] {
  return [...values].sort((left, right) => left.localeCompare(right));
}

function diffTables(
  sqlite: SchemaSnapshot,
  postgres: SchemaSnapshot,
): { sqliteOnly: string[]; postgresOnly: string[]; shared: string[] } {
  const sqliteOnly = sorted([...sqlite.tables.keys()].filter((name) => !postgres.tables.has(name)));
  const postgresOnly = sorted(
    [...postgres.tables.keys()].filter((name) => !sqlite.tables.has(name)),
  );
  const shared = sorted([...sqlite.tables.keys()].filter((name) => postgres.tables.has(name)));
  return { sqliteOnly, postgresOnly, shared };
}

function diffColumns(
  sqlite: SchemaSnapshot,
  postgres: SchemaSnapshot,
  shared: readonly string[],
): { sqliteOnly: Record<string, string[]>; postgresOnly: Record<string, string[]> } {
  const sqliteOnly: Record<string, string[]> = {};
  const postgresOnly: Record<string, string[]> = {};
  for (const table of shared) {
    const sqCols = sqlite.tables.get(table) ?? new Set<string>();
    const pgCols = postgres.tables.get(table) ?? new Set<string>();
    const extraSq = sorted([...sqCols].filter((col) => !pgCols.has(col)));
    const extraPg = sorted([...pgCols].filter((col) => !sqCols.has(col)));
    if (extraSq.length > 0) {
      sqliteOnly[table] = extraSq;
    }
    if (extraPg.length > 0) {
      postgresOnly[table] = extraPg;
    }
  }
  return { sqliteOnly, postgresOnly };
}

function missingUniqueKeys(
  source: SchemaSnapshot,
  target: SchemaSnapshot,
  sharedTables: ReadonlySet<string>,
  normalizeOrgPrefix: boolean,
  ignoredNames: ReadonlySet<string> = new Set(),
): string[] {
  const targetSignatures = new Set(
    target.uniqueKeys
      .filter((entry) => sharedTables.has(entry.table))
      .map((entry) => canonicalUniqueSignature(entry, normalizeOrgPrefix)),
  );
  const missing: string[] = [];
  for (const entry of source.uniqueKeys) {
    if (!sharedTables.has(entry.table) || ignoredNames.has(entry.name)) {
      continue;
    }
    const sig = canonicalUniqueSignature(entry, normalizeOrgPrefix);
    if (!targetSignatures.has(sig)) {
      missing.push(`${entry.name} (${sig})`);
    }
  }
  return sorted(new Set(missing));
}

describe('SQLite <-> Postgres full schema parity', () => {
  test('org tables match between SQLite and Postgres with only documented dialect exceptions', () => {
    const sqlite = loadOrgSqliteSnapshot();
    const postgres = loadOrgPostgresSnapshot();
    const { sqliteOnly, postgresOnly } = diffTables(sqlite, postgres);

    expect(sqliteOnly).toEqual([...INTENTIONAL_SQLITE_ONLY_ORG_TABLES]);
    expect(postgresOnly).toEqual([...INTENTIONAL_POSTGRES_ONLY_ORG_TABLES]);
  });

  test('org columns match across every shared table', () => {
    const sqlite = loadOrgSqliteSnapshot();
    const postgres = loadOrgPostgresSnapshot();
    const { shared } = diffTables(sqlite, postgres);
    const { sqliteOnly, postgresOnly } = diffColumns(sqlite, postgres, shared);

    expect(sqliteOnly).toEqual({});
    expect(postgresOnly).toEqual(INTENTIONAL_POSTGRES_ONLY_ORG_COLUMNS);
  });

  test('every Postgres unique index/constraint on shared org tables exists in SQLite and vice versa', () => {
    const sqlite = loadOrgSqliteSnapshot();
    const postgres = loadOrgPostgresSnapshot();
    const sharedSet = new Set(diffTables(sqlite, postgres).shared);

    expect(missingUniqueKeys(postgres, sqlite, sharedSet, true)).toEqual([]);
    expect(
      missingUniqueKeys(sqlite, postgres, sharedSet, true, INTENTIONAL_SQLITE_ONLY_UNIQUE_NAMES),
    ).toEqual([]);

    expect(sqlite.indexes.get('host_jobs_org_host_running')).toEqual(
      postgres.indexes.get('host_jobs_org_host_running'),
    );
    expect(sqlite.indexes.get('thread_message_queue_client_idx')).toEqual(
      postgres.indexes.get('thread_message_queue_client_idx'),
    );
    for (const indexName of [
      'run_events_org_thread_type_seq_idx',
      'threads_org_active_updated_idx',
      'actors_org_created_id_idx',
      'usage_org_run_idx',
      'workflow_step_attempts_org_child_run_idx',
      'workflow_step_attempts_org_child_thread_idx',
    ]) {
      expect(sqlite.indexes.get(indexName), indexName).toBeDefined();
      expect(sqlite.indexes.get(indexName), indexName).toEqual(postgres.indexes.get(indexName));
    }
  });

  test('inMemoryArtifactCatalog covers every transferable Postgres org table and zero identity/machine tables', async () => {
    const postgresOrg = loadOrgPostgresSnapshot();
    const identityPg = await loadIdentityPostgresSnapshot();
    const machinePg = await loadMachinePostgresSnapshot();
    const catalog = inMemoryArtifactCatalog();
    const pgOnly = new Set<string>(INTENTIONAL_POSTGRES_ONLY_ORG_TABLES);

    const missingFromCatalog = sorted(
      [...postgresOrg.tables.keys()].filter((name) => !pgOnly.has(name) && !catalog.has(name)),
    );
    expect(missingFromCatalog).toEqual([]);
    expect(catalog.has('org_schema_migrations')).toBe(true);

    for (const table of [...identityPg.tables.keys(), ...machinePg.tables.keys()]) {
      expect(catalog.has(table), `catalog must not include ${table}`).toBe(false);
    }
  });

  test('identity schema tables, columns, and indexes match 1:1 between SQLite and Postgres', async () => {
    const sqlite = loadIdentitySqliteSnapshot();
    const postgres = await loadIdentityPostgresSnapshot();
    const { sqliteOnly, postgresOnly, shared } = diffTables(sqlite, postgres);
    const cols = diffColumns(sqlite, postgres, shared);

    expect(sqliteOnly).toEqual([]);
    expect(postgresOnly).toEqual([]);
    expect(cols.sqliteOnly).toEqual({});
    expect(cols.postgresOnly).toEqual({});
    expect(sorted(sqlite.indexes.keys())).toEqual(sorted(postgres.indexes.keys()));
    for (const [name, pgIndex] of postgres.indexes) {
      expect(sqlite.indexes.get(name)).toEqual(pgIndex);
    }
  });

  test('machine schema tables, columns, and indexes match 1:1 between SQLite and Postgres', async () => {
    const sqlite = loadMachineSqliteSnapshot();
    const postgres = await loadMachinePostgresSnapshot();
    const { sqliteOnly, postgresOnly, shared } = diffTables(sqlite, postgres);
    const cols = diffColumns(sqlite, postgres, shared);

    expect(sqliteOnly).toEqual([]);
    expect(postgresOnly).toEqual([]);
    expect(cols.sqliteOnly).toEqual({});
    expect(cols.postgresOnly).toEqual({});
    expect(sorted(sqlite.indexes.keys())).toEqual(sorted(postgres.indexes.keys()));
    for (const [name, pgIndex] of postgres.indexes) {
      expect(sqlite.indexes.get(name)).toEqual(pgIndex);
    }
  });

  test('drift detector catches an unallowlisted Postgres table, column, or unique index', () => {
    const sqlite = loadOrgSqliteSnapshot();
    const drifted = parsePostgresStatements([
      ...loadOrgPostgresSnapshot()
        .tables.keys()
        .map((t) => `CREATE TABLE ${t} (id text)`),
      'CREATE TABLE unallowlisted_drift_table (org_id text NOT NULL, id text PRIMARY KEY)',
      'ALTER TABLE host_jobs ADD COLUMN drift_col text',
      'CREATE UNIQUE INDEX drift_unique_idx ON host_jobs(org_id, kind)',
    ]);

    expect(diffTables(sqlite, drifted).postgresOnly).toContain('unallowlisted_drift_table');
    expect(diffColumns(sqlite, drifted, ['host_jobs']).postgresOnly.host_jobs).toContain(
      'drift_col',
    );
    expect(missingUniqueKeys(drifted, sqlite, new Set(['host_jobs']), true)).toContain(
      'drift_unique_idx (host_jobs|kind|)',
    );
  });
});
