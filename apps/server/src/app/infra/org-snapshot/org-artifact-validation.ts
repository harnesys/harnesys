import { Database } from 'bun:sqlite';
import { OrgBackupInvalidException } from '../../domain/org/org.error.ts';
import { ensureOrgSchema } from '../org-sqlite/org-sql-ensure.ts';
import { quoteSqlIdentifier } from './org-sql-identifier.ts';
import { loadSqliteArtifactCatalog, type SqliteTableMeta } from './org-sqlite-catalog.ts';
import type { OrgTransferPlan } from './org-transfer-plan.ts';

export function openArtifact(artifactPath: string): Database {
  try {
    return new Database(artifactPath, { readonly: true });
  } catch (error) {
    throw new OrgBackupInvalidException(
      `org.db cannot be opened: ${error instanceof Error ? error.message : 'unknown error'}`,
    );
  }
}

export function assertArtifactReadable(artifact: Database): string {
  try {
    assertArtifactIntegrity(artifact);
    const rows = artifact.query('SELECT id FROM orgs').all() as Array<{ id: string }>;
    if (rows.length !== 1) {
      throw new OrgBackupInvalidException('org.db must contain exactly one organization row');
    }
    const row = rows[0];
    if (row === undefined) {
      throw new OrgBackupInvalidException('org.db must contain an organization row');
    }
    return row.id;
  } catch (error) {
    if (error instanceof OrgBackupInvalidException) {
      throw error;
    }
    throw new OrgBackupInvalidException(
      `org.db is not a readable organization database: ${
        error instanceof Error ? error.message : 'unknown error'
      }`,
    );
  }
}

export function assertArtifactIntegrity(artifact: Database): void {
  const integrity = artifact.query('PRAGMA integrity_check').all() as Array<{
    integrity_check: string;
  }>;
  if (integrity.length !== 1 || integrity[0]?.integrity_check !== 'ok') {
    throw new OrgBackupInvalidException('org.db failed the integrity check');
  }
  const foreignKeys = artifact.query('PRAGMA foreign_key_check').all() as Array<{
    table: string;
    parent: string;
  }>;
  if (foreignKeys.length > 0) {
    const tables = [...new Set(foreignKeys.map((row) => `${row.table}->${row.parent}`))];
    throw new OrgBackupInvalidException(
      `org.db failed the foreign-key check: ${tables.join(', ')}`,
    );
  }
}

export function assertNoDroppedTables(artifact: Database, plan: OrgTransferPlan): void {
  for (const table of plan.artifactOnlyTables) {
    const row = artifact
      .query(`SELECT COUNT(*) AS count FROM ${quoteSqlIdentifier(table)}`)
      .get() as { count: number } | null;
    const count = row?.count ?? 0;
    if (count > 0) {
      throw new OrgBackupInvalidException(
        `table ${table} is not part of the Postgres org schema and ${count} rows would be lost`,
      );
    }
  }
}

export function inMemoryArtifactCatalog(): ReadonlyMap<string, SqliteTableMeta> {
  const artifact = new Database(':memory:');
  try {
    ensureOrgSchema((statement) => artifact.exec(statement));
    return loadSqliteArtifactCatalog(artifact);
  } finally {
    artifact.close();
  }
}
