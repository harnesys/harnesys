import type { Database } from 'bun:sqlite';
import { sql } from 'kysely';
import {
  OrgBackupConflictException,
  OrgBackupInvalidException,
} from '../../domain/org/org.error.ts';
import type { OrgArtifactImportReport, OrgArtifactTableReport } from './org-artifact.types.ts';
import { type PostgresBinding, sqliteValueToPostgres } from './org-artifact-codec.ts';
import {
  artifactFileFacts,
  artifactFileReport,
  assertArtifactReadable,
  assertNoDroppedTables,
  inMemoryArtifactCatalog,
  openArtifact,
} from './org-artifact-validation.ts';
import type { OrgExecutor } from './org-executor.ts';
import { loadPostgresOrgCatalog, orgCatalogTableNames } from './org-postgres-catalog.ts';
import { quoteSqlIdentifier } from './org-sql-identifier.ts';
import { loadSqliteArtifactCatalog } from './org-sqlite-catalog.ts';
import {
  type OrgCleanupTable,
  type OrgTransferPlan,
  type OrgTransferTable,
  planOrgCleanup,
  planOrgTransfer,
} from './org-transfer-plan.ts';

export interface OrgArtifactImportOptions {
  readonly replace?: boolean;
}

interface SelfReferenceRow {
  readonly primaryKey: Readonly<Record<string, string | number | null>>;
  readonly values: Readonly<Record<string, PostgresBinding>>;
}

const MAX_INSERT_PARAMETERS = 30_000;
const MAX_INSERT_ROWS = 250;

export async function readOrgArtifact(
  executor: OrgExecutor,
  orgId: string,
  artifactPath: string,
  options: OrgArtifactImportOptions = {},
): Promise<OrgArtifactImportReport> {
  const artifact = openArtifact(artifactPath);
  try {
    const facts = await artifactFileFacts(artifactPath);
    const source = assertArtifactReadable(artifact);
    const sqlite = loadSqliteArtifactCatalog(artifact);
    const postgres = await loadPostgresOrgCatalog(
      executor,
      orgCatalogTableNames(new Set(sqlite.keys())),
    );
    const plan = planOrgTransfer(postgres, sqlite);
    assertNoDroppedTables(artifact, plan);
    if (options.replace === true) {
      await deleteOrgRows(executor, planOrgCleanup(postgres), orgId);
    } else {
      const existing = await countPlanRows(executor, plan, orgId);
      if (existing > 0) {
        throw new OrgBackupConflictException(orgId);
      }
    }
    const tables = await importTables(executor, artifact, plan, source.orgId, orgId);
    return {
      sourceOrgId: source.orgId,
      sourceOrgName: source.orgName,
      orgId,
      tables,
      skippedArtifactTables: plan.artifactOnlyTables,
      artifact: artifactFileReport(facts),
    };
  } finally {
    artifact.close();
  }
}

export async function countPostgresOrgRows(executor: OrgExecutor, orgId: string): Promise<number> {
  const sqlite = inMemoryArtifactCatalog();
  const postgres = await loadPostgresOrgCatalog(executor, new Set(sqlite.keys()));
  return countPlanRows(executor, planOrgTransfer(postgres, sqlite), orgId);
}
export async function clearPostgresOrg(executor: OrgExecutor, orgId: string): Promise<void> {
  const postgres = await loadPostgresOrgCatalog(
    executor,
    orgCatalogTableNames(new Set(inMemoryArtifactCatalog().keys())),
  );
  await deleteOrgRows(executor, planOrgCleanup(postgres), orgId);
}
async function importTables(
  executor: OrgExecutor,
  artifact: Database,
  plan: OrgTransferPlan,
  sourceOrgId: string,
  orgId: string,
): Promise<OrgArtifactTableReport[]> {
  const tables: OrgArtifactTableReport[] = [];
  for (const table of plan.tables) {
    const rows = selectArtifactRows(artifact, table, sourceOrgId);
    if (rows.length === 0) {
      continue;
    }
    const columns = transferColumns(table);
    const selfColumns = new Set(table.selfReferences.flat());
    const selfReferences = buildRows(rows, table, columns, selfColumns, orgId);
    await insertRows(executor, table, columns, selfReferences.rows);
    if (selfColumns.size > 0) {
      await updateSelfReferences(executor, table, selfReferences.values);
    }
    const inserted = await countTableRows(executor, table, orgId);
    if (inserted !== rows.length) {
      throw new OrgBackupInvalidException(
        `table ${table.name} imported ${inserted} of ${rows.length} rows`,
      );
    }
    tables.push({ table: table.name, rows: rows.length });
  }
  return tables;
}

function selectArtifactRows(
  artifact: Database,
  table: OrgTransferTable,
  sourceOrgId: string,
): Array<Record<string, unknown>> {
  const quoted = quoteSqlIdentifier(table.name);
  if (table.sqliteColumns.includes('org_id')) {
    const stray = artifact
      .query(`SELECT COUNT(*) AS count FROM ${quoted} WHERE org_id IS NULL OR org_id <> ?`)
      .get(sourceOrgId) as { count: number } | null;
    if ((stray?.count ?? 0) > 0) {
      throw new OrgBackupInvalidException(
        `table ${table.name} contains ${stray?.count ?? 0} rows outside org ${sourceOrgId}`,
      );
    }
    return artifact.query(`SELECT * FROM ${quoted} WHERE org_id = ?`).all(sourceOrgId) as Array<
      Record<string, unknown>
    >;
  }
  if (table.name === 'orgs') {
    return artifact.query(`SELECT * FROM ${quoted} WHERE id = ?`).all(sourceOrgId) as Array<
      Record<string, unknown>
    >;
  }
  return artifact.query(`SELECT * FROM ${quoted}`).all() as Array<Record<string, unknown>>;
}

function transferColumns(table: OrgTransferTable): string[] {
  const sqlite = new Set(table.sqliteColumns);
  const columns: string[] = [];
  for (const [name, column] of table.postgresColumns) {
    if (column.generated) {
      continue;
    }
    if (sqlite.has(name) || name === 'org_id' || isDeliveryKey(table.name, name)) {
      columns.push(name);
      continue;
    }
    if (!column.nullable && column.defaultValue === null) {
      throw new OrgBackupInvalidException(
        `table ${table.name} requires column ${name} but org.db does not have it`,
      );
    }
  }
  return columns;
}

function buildRows(
  rows: readonly Record<string, unknown>[],
  table: OrgTransferTable,
  columns: readonly string[],
  selfColumns: ReadonlySet<string>,
  orgId: string,
): { rows: Array<Record<string, unknown>>; values: SelfReferenceRow[] } {
  const values: Array<Record<string, unknown>> = [];
  const selfReferences: SelfReferenceRow[] = [];
  for (const row of rows) {
    const built = buildRow(row, table, columns, selfColumns, orgId);
    values.push(built);
    const selfValues = selfReferenceValues(row, table, selfColumns);
    if (Object.values(selfValues).some((value) => value !== null)) {
      selfReferences.push({ primaryKey: primaryKeyOf(table, built), values: selfValues });
    }
  }
  return { rows: values, values: selfReferences };
}

function buildRow(
  row: Record<string, unknown>,
  table: OrgTransferTable,
  columns: readonly string[],
  selfColumns: ReadonlySet<string>,
  orgId: string,
): Record<string, unknown> {
  const built: Record<string, unknown> = {};
  for (const name of columns) {
    const column = table.postgresColumns.get(name);
    if (column === undefined) {
      throw new OrgBackupInvalidException(`table ${table.name} has no column ${name}`);
    }
    if (selfColumns.has(name)) {
      if (!column.nullable) {
        throw new OrgBackupInvalidException(
          `table ${table.name} column ${name} is a required self reference`,
        );
      }
      built[name] = null;
      continue;
    }
    built[name] = sqliteValueToPostgres(targetValue(row, table, name, orgId), column);
  }
  return built;
}

function selfReferenceValues(
  row: Record<string, unknown>,
  table: OrgTransferTable,
  selfColumns: ReadonlySet<string>,
): Record<string, PostgresBinding> {
  const values: Record<string, PostgresBinding> = {};
  for (const name of selfColumns) {
    const column = table.postgresColumns.get(name);
    if (column !== undefined) {
      values[name] = sqliteValueToPostgres(row[name], column);
    }
  }
  return values;
}

function targetValue(
  row: Record<string, unknown>,
  table: OrgTransferTable,
  column: string,
  orgId: string,
): unknown {
  if (column === 'org_id' || (table.name === 'orgs' && column === 'id')) {
    return orgId;
  }
  if (isDeliveryKey(table.name, column) && row[column] == null) {
    const notificationId = row.notification_id;
    return typeof notificationId === 'string' && notificationId.length > 0
      ? `notification:${notificationId}`
      : row[column];
  }
  return row[column];
}
function isDeliveryKey(table: string, column: string): boolean {
  return table === 'notification_delivery_queue' && column === 'delivery_key';
}
function primaryKeyOf(
  table: OrgTransferTable,
  row: Readonly<Record<string, unknown>>,
): Record<string, string | number | null> {
  if (table.primaryKey.length === 0) {
    throw new OrgBackupInvalidException(`table ${table.name} has no primary key`);
  }
  const primaryKey: Record<string, string | number | null> = {};
  for (const column of table.primaryKey) {
    const value = row[column];
    if (typeof value === 'string' || typeof value === 'number' || value == null) {
      primaryKey[column] = value ?? null;
      continue;
    }
    throw new OrgBackupInvalidException(`table ${table.name} primary key is not scalar`);
  }
  return primaryKey;
}

async function insertRows(
  executor: OrgExecutor,
  table: OrgTransferTable,
  columns: readonly string[],
  rows: readonly Readonly<Record<string, unknown>>[],
): Promise<void> {
  const chunkSize = Math.max(
    1,
    Math.min(MAX_INSERT_ROWS, Math.floor(MAX_INSERT_PARAMETERS / columns.length)),
  );
  for (let index = 0; index < rows.length; index += chunkSize) {
    const chunk = rows.slice(index, index + chunkSize);
    const values = sql.join(
      chunk.map(
        (row) =>
          sql`(${sql.join(
            columns.map((column) => sql`${row[column]}`),
            sql`, `,
          )})`,
      ),
      sql`, `,
    );
    await sql`
      INSERT INTO ${sql.table(table.name)}
        (${sql.join(
          columns.map((column) => sql.ref(column)),
          sql`, `,
        )})
      VALUES ${values}
    `.execute(executor);
  }
}

async function updateSelfReferences(
  executor: OrgExecutor,
  table: OrgTransferTable,
  rows: readonly SelfReferenceRow[],
): Promise<void> {
  for (const row of rows) {
    const assignments = sql.join(
      Object.entries(row.values).map(([column, value]) => sql`${sql.ref(column)} = ${value}`),
      sql`, `,
    );
    const key = sql.join(
      Object.entries(row.primaryKey).map(([column, value]) => sql`${sql.ref(column)} = ${value}`),
      sql` AND `,
    );
    await sql`UPDATE ${sql.table(table.name)} SET ${assignments} WHERE ${key}`.execute(executor);
  }
}

async function countPlanRows(
  executor: OrgExecutor,
  plan: OrgTransferPlan,
  orgId: string,
): Promise<number> {
  let total = 0;
  for (const table of plan.tables) {
    total += await countTableRows(executor, table, orgId);
  }
  return total;
}

async function countTableRows(
  executor: OrgExecutor,
  table: OrgTransferTable,
  orgId: string,
): Promise<number> {
  const scope = table.name === 'orgs' ? 'id' : 'org_id';
  const result = await sql<{ count: number }>`
    SELECT COUNT(*)::int AS count
    FROM ${sql.table(table.name)}
    WHERE ${sql.ref(scope)} = ${orgId}
  `.execute(executor);
  return result.rows[0]?.count ?? 0;
}

async function deleteOrgRows(
  executor: OrgExecutor,
  tables: readonly OrgCleanupTable[],
  orgId: string,
): Promise<void> {
  for (const table of tables) {
    await sql`
      DELETE FROM ${sql.table(table.name)} WHERE ${sql.ref(table.scope)} = ${orgId}
    `.execute(executor);
  }
}
