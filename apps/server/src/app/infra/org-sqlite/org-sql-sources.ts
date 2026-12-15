import type { ColumnInfo } from './org-sql-usage.ts';

export const CREATE_SOURCES_SQL = `
CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY NOT NULL,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  distribution_json TEXT NOT NULL,
  ui_visibility TEXT NOT NULL DEFAULT 'org',
  managed INTEGER NOT NULL DEFAULT 0,
  is_default INTEGER NOT NULL DEFAULT 0,
  lsp_json TEXT,
  vcs_json TEXT,
  availability_json TEXT NOT NULL DEFAULT '[]',
  fingerprint_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS sources_managed_unique
  ON sources(org_id) WHERE managed = 1;
`;

export const CREATE_SOURCE_MATERIALIZATIONS_SQL = `
CREATE TABLE IF NOT EXISTS source_materializations (
  org_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  host_id TEXT NOT NULL,
  origin TEXT NOT NULL,
  local_path TEXT,
  path_key TEXT,
  layout_version INTEGER NOT NULL DEFAULT 1,
  operation_id TEXT,
  state TEXT NOT NULL,
  last_error TEXT,
  revision INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  last_conflict_paths TEXT NOT NULL DEFAULT '[]',
  refresh_required INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (org_id, source_id, host_id)
);
`;

export const CREATE_SOURCE_MATERIALIZATION_PROJECTIONS_SQL = `
CREATE TABLE IF NOT EXISTS source_materialization_projections (
  org_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  host_id TEXT NOT NULL,
  state TEXT NOT NULL,
  local_path TEXT,
  path_key TEXT,
  layout_version INTEGER NOT NULL DEFAULT 1,
  operation_id TEXT,
  revision INTEGER NOT NULL,
  last_confirmed_at TEXT NOT NULL,
  last_error_code TEXT,
  last_conflict_paths TEXT NOT NULL DEFAULT '[]',
  refresh_required INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (org_id, source_id, host_id)
);
`;

export const CREATE_SOURCE_PATH_LOCKS_SQL = `
CREATE TABLE IF NOT EXISTS source_path_locks (
  org_id TEXT NOT NULL,
  host_id TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  source_id TEXT,
  worktree_id TEXT,
  phase TEXT NOT NULL,
  journal_json TEXT NOT NULL DEFAULT '[]',
  acquired_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (org_id, host_id)
);
`;

export const CREATE_SOURCE_BACKUP_SELECTION_SQL = `
CREATE TABLE IF NOT EXISTS source_backup_selection (
  org_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  include INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (org_id, source_id)
);
`;

const SOURCE_MATERIALIZATIONS_PATH_UNIQUE_SQL = `
CREATE UNIQUE INDEX source_materializations_path_unique
  ON source_materializations(org_id, host_id, path_key)
  WHERE local_path IS NOT NULL;
`;

const SOURCE_MATERIALIZATIONS_OPERATION_UNIQUE_SQL = `
CREATE UNIQUE INDEX source_materializations_operation_unique
  ON source_materializations(org_id, host_id, operation_id)
  WHERE operation_id IS NOT NULL;
`;

const SOURCE_MATERIALIZATIONS_PATH_DUPLICATES_SQL = `
SELECT org_id || '|' || host_id || '|' || path_key AS name
  FROM source_materializations
  WHERE local_path IS NOT NULL AND path_key IS NOT NULL
  GROUP BY org_id, host_id, path_key
  HAVING COUNT(*) > 1;
`;

const SOURCE_MATERIALIZATIONS_PATH_OVERLAPS_SQL = `
SELECT a.org_id || '|' || a.host_id || '|' || a.path_key || ' <> ' || b.path_key AS name
  FROM source_materializations a
  JOIN source_materializations b
    ON a.org_id = b.org_id
   AND a.host_id = b.host_id
   AND a.path_key < b.path_key
   AND substr(b.path_key, 1, length(a.path_key) + 1) = a.path_key || '/'
  WHERE a.local_path IS NOT NULL AND a.path_key IS NOT NULL
    AND b.local_path IS NOT NULL AND b.path_key IS NOT NULL;
`;

const SOURCE_MATERIALIZATIONS_OPERATION_DUPLICATES_SQL = `
SELECT org_id || '|' || host_id || '|' || operation_id AS name
  FROM source_materializations
  WHERE operation_id IS NOT NULL
  GROUP BY org_id, host_id, operation_id
  HAVING COUNT(*) > 1;
`;

const SOURCE_DEFAULT_DUPLICATES_SQL = `
SELECT org_id AS name
  FROM sources
  WHERE is_default = 1
  GROUP BY org_id
  HAVING COUNT(*) > 1;
`;

export function migrateSourceDefaultColumn(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
): void {
  if (!all) {
    exec(
      `CREATE UNIQUE INDEX IF NOT EXISTS sources_default_unique
  ON sources(org_id) WHERE is_default = 1;`,
    );
    return;
  }
  const present = new Set(all(`PRAGMA table_info(sources)`).map((col) => col.name));
  if (!present.has('is_default')) {
    exec('ALTER TABLE sources ADD COLUMN is_default INTEGER NOT NULL DEFAULT 0');
    exec(`UPDATE sources SET is_default = CASE WHEN managed = 1 THEN 1 ELSE 0 END`);
  }
  ensureSqliteUniqueIndex({
    exec,
    all,
    table: 'sources',
    indexName: 'sources_default_unique',
    createSql: `CREATE UNIQUE INDEX sources_default_unique
  ON sources(org_id) WHERE is_default = 1;`,
    offendingSql: [SOURCE_DEFAULT_DUPLICATES_SQL],
  });
}

export function ensureSqliteColumns(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
  table: string,
  columns: Array<{ name: string; ddl: string }>,
): void {
  const present = new Set(all(`PRAGMA table_info(${table})`).map((col) => col.name));
  for (const column of columns) {
    if (!present.has(column.name)) {
      exec(`ALTER TABLE ${table} ADD COLUMN ${column.name} ${column.ddl}`);
    }
  }
}

interface SqliteUniqueIndexRequest {
  exec: (sql: string) => void;
  all: (sql: string) => ColumnInfo[];
  table: string;
  indexName: string;
  createSql: string;
  offendingSql: readonly string[];
}

export function ensureSqliteUniqueIndex({
  exec,
  all,
  table,
  indexName,
  createSql,
  offendingSql,
}: SqliteUniqueIndexRequest): void {
  const indexes = all(`PRAGMA index_list(${table})`);
  if (indexes.some((index) => index.name === indexName)) {
    return;
  }
  const offending = offendingSql.flatMap((query) => all(query).map((row) => row.name));
  if (offending.length > 0) {
    throw new Error(`${indexName}: offending rows must be cleaned up: ${offending.join('; ')}`);
  }
  exec(createSql);
}

export function migrateSourceMaterializationPathColumns(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
): void {
  if (!all) {
    return;
  }
  ensureSqliteColumns(exec, all, 'source_materializations', [
    { name: 'path_key', ddl: 'TEXT' },
    { name: 'layout_version', ddl: 'INTEGER NOT NULL DEFAULT 1' },
    { name: 'operation_id', ddl: 'TEXT' },
  ]);
  ensureSqliteUniqueIndex({
    exec,
    all,
    table: 'source_materializations',
    indexName: 'source_materializations_path_unique',
    createSql: SOURCE_MATERIALIZATIONS_PATH_UNIQUE_SQL,
    offendingSql: [
      SOURCE_MATERIALIZATIONS_PATH_DUPLICATES_SQL,
      SOURCE_MATERIALIZATIONS_PATH_OVERLAPS_SQL,
    ],
  });
  ensureSqliteUniqueIndex({
    exec,
    all,
    table: 'source_materializations',
    indexName: 'source_materializations_operation_unique',
    createSql: SOURCE_MATERIALIZATIONS_OPERATION_UNIQUE_SQL,
    offendingSql: [SOURCE_MATERIALIZATIONS_OPERATION_DUPLICATES_SQL],
  });
}

export function migrateSourceMaterializationProjectionPathColumns(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
): void {
  if (!all) {
    return;
  }
  ensureSqliteColumns(exec, all, 'source_materialization_projections', [
    { name: 'local_path', ddl: 'TEXT' },
    { name: 'path_key', ddl: 'TEXT' },
    { name: 'layout_version', ddl: 'INTEGER NOT NULL DEFAULT 1' },
    { name: 'operation_id', ddl: 'TEXT' },
  ]);
}

export function migrateSourcePathLocks(exec: (sql: string) => void): void {
  exec(CREATE_SOURCE_PATH_LOCKS_SQL);
}

export function migrateSourceBackupSelection(exec: (sql: string) => void): void {
  exec(CREATE_SOURCE_BACKUP_SELECTION_SQL);
}
