import type { Database } from 'bun:sqlite';
import { OrgSchemaVersionError } from './org-migration.error.ts';

export interface OrgMigrationRequest {
  sqlite: Database;
  orgId: string;
  version: string;
  knownVersions: readonly string[];
  destructive?: boolean;
  now?: string;
  seed?: () => void;
}

export interface OrgMigrationResult {
  applied: boolean;
}

export function ensureOrgMigrationLedger(sqlite: Database): void {
  sqlite.exec(`
CREATE TABLE IF NOT EXISTS org_schema_migrations (
  version    TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
)
`);
}

export function assertOrgSchemaSupported(
  sqlite: Database,
  orgId: string,
  knownVersions: readonly string[],
): void {
  ensureOrgMigrationLedger(sqlite);
  const row = sqlite.query('SELECT MAX(version) AS version FROM org_schema_migrations').get() as {
    version: string | null;
  } | null;
  const stored = row?.version ?? null;
  const supported = [...knownVersions].sort().at(-1);
  if (stored !== null && supported !== undefined && stored > supported) {
    throw new OrgSchemaVersionError(orgId, stored, supported);
  }
}

export function orgMigrationApplied(sqlite: Database, version: string): boolean {
  ensureOrgMigrationLedger(sqlite);
  return hasVersion(sqlite, version);
}

export function runOrgMigration(
  request: OrgMigrationRequest,
  work: () => void,
): OrgMigrationResult {
  const { sqlite, orgId, version, knownVersions, destructive = false } = request;
  ensureOrgMigrationLedger(sqlite);
  assertOrgSchemaSupported(sqlite, orgId, knownVersions);
  if (hasVersion(sqlite, version)) {
    return { applied: false };
  }
  if (destructive) {
    sqlite.exec('PRAGMA foreign_keys=OFF');
  }
  let began = false;
  try {
    sqlite.exec('BEGIN IMMEDIATE');
    began = true;
    request.seed?.();
    work();
    assertForeignKeysClean(sqlite, orgId, version);
    const appliedAt = request.now ?? new Date().toISOString();
    sqlite.run('INSERT INTO org_schema_migrations (version, applied_at) VALUES (?, ?)', [
      version,
      appliedAt,
    ]);
    sqlite.exec('COMMIT');
    began = false;
    return { applied: true };
  } catch (error) {
    if (began) {
      try {
        sqlite.exec('ROLLBACK');
      } catch {
        throw new AggregateError([error], `org ${orgId} migration ${version} rollback failed`);
      }
    }
    throw error;
  } finally {
    sqlite.exec('PRAGMA foreign_keys=ON');
  }
}

function hasVersion(sqlite: Database, version: string): boolean {
  const row = sqlite
    .query('SELECT version FROM org_schema_migrations WHERE version = ?')
    .get(version) as { version: string } | null;
  return row !== null;
}

function assertForeignKeysClean(sqlite: Database, orgId: string, version: string): void {
  const rows = sqlite.query('PRAGMA foreign_key_check').all() as Array<{ table?: string }>;
  if (rows.length === 0) {
    return;
  }
  const tables = [...new Set(rows.map((row) => row.table ?? 'unknown'))].join(', ');
  throw new Error(`org ${orgId} migration ${version} left foreign key violations in ${tables}`);
}
