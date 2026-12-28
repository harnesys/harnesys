import { Database } from 'bun:sqlite';
import { createHash } from 'node:crypto';
import { createReadStream, statSync } from 'node:fs';
import { OrgBackupInvalidException } from '../../domain/org/org.error.ts';
import { runOrgMigrations } from '../org-sqlite/org-migrations.ts';
import { ensureOrgSchema } from '../org-sqlite/org-sql-ensure.ts';
import type { OrgArtifactFileReport } from './org-artifact.types.ts';
import { quoteSqlIdentifier } from './org-sql-identifier.ts';
import { loadSqliteArtifactCatalog, type SqliteTableMeta } from './org-sqlite-catalog.ts';
import type { OrgTransferPlan } from './org-transfer-plan.ts';

export interface OrgArtifactFacts {
  readonly orgId: string;
  readonly orgName: string;
}

export interface OrgArtifactFileFacts {
  readonly sizeBytes: number;
  readonly sha256: string;
}

export function openArtifact(artifactPath: string): Database {
  try {
    return new Database(artifactPath, { readonly: true });
  } catch (error) {
    throw new OrgBackupInvalidException(
      `org.db cannot be opened: ${error instanceof Error ? error.message : 'unknown error'}`,
    );
  }
}

export async function artifactFileFacts(artifactPath: string): Promise<OrgArtifactFileFacts> {
  const hash = createHash('sha256');
  const stream = createReadStream(artifactPath);
  for await (const chunk of stream) {
    hash.update(chunk);
  }
  return { sizeBytes: statSync(artifactPath).size, sha256: hash.digest('hex') };
}

export function artifactFileReport(facts: OrgArtifactFileFacts): OrgArtifactFileReport {
  return {
    sizeBytes: facts.sizeBytes,
    sha256: facts.sha256,
    integrity: 'ok',
    foreignKeys: 'ok',
    schemaVersion: null,
  };
}

export function assertArtifactReadable(artifact: Database): OrgArtifactFacts {
  try {
    assertArtifactIntegrity(artifact);
    const rows = artifact.query('SELECT id, name FROM orgs').all() as Array<{
      id: string;
      name: string;
    }>;
    if (rows.length !== 1) {
      throw new OrgBackupInvalidException('org.db must contain exactly one organization row');
    }
    const row = rows[0];
    if (row === undefined) {
      throw new OrgBackupInvalidException('org.db must contain an organization row');
    }
    return { orgId: row.id, orgName: row.name };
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

export function assertSqliteArtifactMatchesOrg(artifactPath: string, expectedOrgId: string): void {
  const artifact = openArtifact(artifactPath);
  try {
    const facts = assertArtifactReadable(artifact);
    if (facts.orgId !== expectedOrgId) {
      throw new OrgBackupInvalidException(
        `org.db belongs to org ${facts.orgId}, expected ${expectedOrgId}`,
      );
    }
  } finally {
    artifact.close();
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

const IGNORED_ARTIFACT_ONLY_TABLES = new Set<string>(['org_schema_migrations']);

export function assertNoDroppedTables(artifact: Database, plan: OrgTransferPlan): void {
  for (const table of plan.artifactOnlyTables) {
    if (IGNORED_ARTIFACT_ONLY_TABLES.has(table)) {
      continue;
    }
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
    ensureOrgSchema(
      (statement) => artifact.exec(statement),
      (statement) => artifact.query(statement).all() as { name: string }[],
      '',
    );
    runOrgMigrations(artifact, '', []);
    return loadSqliteArtifactCatalog(artifact);
  } finally {
    artifact.close();
  }
}
