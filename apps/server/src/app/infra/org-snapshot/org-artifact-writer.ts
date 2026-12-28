import { Database } from 'bun:sqlite';
import { rmSync } from 'node:fs';
import { sql } from 'kysely';
import { OrgBackupInvalidException, OrgNotFoundException } from '../../domain/org/org.error.ts';
import { runOrgMigrations } from '../org-sqlite/org-migrations.ts';
import { ensureOrgSchema } from '../org-sqlite/org-sql-ensure.ts';
import type { OrgArtifactExportReport, OrgArtifactTableReport } from './org-artifact.types.ts';
import { postgresValueToSqlite } from './org-artifact-codec.ts';
import { assertArtifactIntegrity } from './org-artifact-validation.ts';
import type { OrgExecutor } from './org-executor.ts';
import { loadPostgresOrgCatalog } from './org-postgres-catalog.ts';
import { quoteSqlIdentifier } from './org-sql-identifier.ts';
import { loadSqliteArtifactCatalog } from './org-sqlite-catalog.ts';
import { type OrgTransferTable, planOrgTransfer } from './org-transfer-plan.ts';

export async function beginRepeatableReadExport(executor: OrgExecutor): Promise<void> {
  await sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`.execute(executor);
}

export async function writeOrgArtifact(
  executor: OrgExecutor,
  orgId: string,
  outPath: string,
): Promise<OrgArtifactExportReport> {
  rmSync(outPath, { force: true });
  const artifact = new Database(outPath, { create: true });
  try {
    ensureOrgSchema(
      (statement) => artifact.exec(statement),
      (statement) => artifact.query(statement).all() as { name: string }[],
      orgId,
    );
    runOrgMigrations(artifact, orgId, []);
    artifact.exec('PRAGMA foreign_keys = OFF');
    const sqlite = loadSqliteArtifactCatalog(artifact);
    const postgres = await loadPostgresOrgCatalog(executor, new Set(sqlite.keys()));
    const plan = planOrgTransfer(postgres, sqlite);
    const orgRows = await selectOrgRows(executor, 'orgs', orgId);
    if (orgRows.length === 0) {
      throw new OrgNotFoundException(orgId);
    }
    const tables: OrgArtifactTableReport[] = [];
    artifact.exec('BEGIN IMMEDIATE');
    try {
      for (const table of plan.tables) {
        const rows = await selectOrgRows(executor, table.name, orgId);
        if (rows.length === 0) {
          continue;
        }
        insertSqliteRows(artifact, table, rows);
        tables.push({ table: table.name, rows: rows.length });
      }
      artifact.exec('COMMIT');
    } catch (error) {
      if (artifact.inTransaction) {
        artifact.exec('ROLLBACK');
      }
      throw error;
    }
    assertArtifactIntegrity(artifact);
    artifact.close();
    return { orgId, tables };
  } catch (error) {
    artifact.close();
    rmSync(outPath, { force: true });
    throw error;
  }
}

async function selectOrgRows(
  executor: OrgExecutor,
  table: string,
  orgId: string,
): Promise<Array<Record<string, unknown>>> {
  const scope = table === 'orgs' ? 'id' : 'org_id';
  const result = await sql<Record<string, unknown>>`
    SELECT * FROM ${sql.table(table)} WHERE ${sql.ref(scope)} = ${orgId}
  `.execute(executor);
  return result.rows;
}

function insertSqliteRows(
  artifact: Database,
  table: OrgTransferTable,
  rows: readonly Record<string, unknown>[],
): void {
  const tableName = table.name;
  const columns = table.sqliteColumns.filter((name) => {
    const column = table.postgresColumns.get(name);
    return column !== undefined && !column.generated;
  });
  if (columns.length === 0) {
    throw new OrgBackupInvalidException(`table ${tableName} has no transferable columns`);
  }
  const statement = artifact.prepare(
    `INSERT INTO ${quoteSqlIdentifier(tableName)} ` +
      `(${columns.map(quoteSqlIdentifier).join(', ')}) ` +
      `VALUES (${columns.map(() => '?').join(', ')})`,
  );
  try {
    for (const row of rows) {
      statement.run(
        ...columns.map((name) => {
          const column = table.postgresColumns.get(name);
          if (column === undefined) {
            throw new OrgBackupInvalidException(`column ${tableName}.${name} is missing`);
          }
          return postgresValueToSqlite(row[name], column);
        }),
      );
    }
  } finally {
    statement.finalize();
  }
}
