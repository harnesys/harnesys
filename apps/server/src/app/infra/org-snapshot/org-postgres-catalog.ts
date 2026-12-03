import { sql } from 'kysely';
import type { OrgExecutor } from './org-executor.ts';

export interface PgColumnMeta {
  readonly name: string;
  readonly dataType: string;
  readonly nullable: boolean;
  readonly generated: boolean;
  readonly defaultValue: string | null;
}

export interface PgForeignKeyMeta {
  readonly columns: readonly string[];
  readonly parentTable: string;
}

export interface PgTableMeta {
  readonly name: string;
  readonly columns: ReadonlyMap<string, PgColumnMeta>;
  readonly primaryKey: readonly string[];
  readonly foreignKeys: readonly PgForeignKeyMeta[];
}

interface PgColumnRow {
  readonly table_name: string;
  readonly column_name: string;
  readonly data_type: string;
  readonly is_nullable: string;
  readonly is_generated: string;
  readonly column_default: string | null;
}

interface PgPrimaryKeyRow {
  readonly table_name: string;
  readonly column_name: string;
}

interface PgForeignKeyRow {
  readonly name: string;
  readonly table_name: string;
  readonly parent_table: string;
  readonly column_name: string;
}

interface MutableForeignKey {
  readonly key: string;
  readonly parentTable: string;
  readonly columns: string[];
}

const POSTGRES_ONLY_ORG_TABLES = ['knowledge_vectors', 'model_quota_reservations'] as const;

export function orgCatalogTableNames(artifactTables: ReadonlySet<string>): ReadonlySet<string> {
  return new Set([...artifactTables, ...POSTGRES_ONLY_ORG_TABLES]);
}

export async function loadPostgresOrgCatalog(
  executor: OrgExecutor,
  includeTables?: ReadonlySet<string>,
): Promise<ReadonlyMap<string, PgTableMeta>> {
  const tableNames = await loadOrgTableNames(executor, includeTables);
  if (tableNames.size === 0) {
    return new Map();
  }
  const columns = groupColumns(
    await sql<PgColumnRow>`
      SELECT table_name, column_name, data_type, is_nullable, is_generated, column_default
      FROM information_schema.columns
      WHERE table_schema = current_schema()
      ORDER BY table_name, ordinal_position
    `
      .execute(executor)
      .then((result) => result.rows),
    tableNames,
  );
  const primaryKeys = groupPrimaryKeys(
    await sql<PgPrimaryKeyRow>`
      SELECT child.relname AS table_name, att.attname AS column_name
      FROM pg_constraint con
      JOIN pg_class child ON child.oid = con.conrelid
      JOIN pg_namespace ns ON ns.oid = con.connamespace
      JOIN LATERAL unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord) ON true
      JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = k.attnum
      WHERE con.contype = 'p' AND ns.nspname = current_schema()
      ORDER BY child.relname, k.ord
    `
      .execute(executor)
      .then((result) => result.rows),
    tableNames,
  );
  const foreignKeys = groupForeignKeys(
    await sql<PgForeignKeyRow>`
      SELECT con.conname AS name,
             child.relname AS table_name,
             parent.relname AS parent_table,
             att.attname AS column_name
      FROM pg_constraint con
      JOIN pg_class child ON child.oid = con.conrelid
      JOIN pg_class parent ON parent.oid = con.confrelid
      JOIN pg_namespace ns ON ns.oid = con.connamespace
      JOIN LATERAL unnest(con.conkey) WITH ORDINALITY AS ck(attnum, ord) ON true
      JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = ck.attnum
      WHERE con.contype = 'f' AND ns.nspname = current_schema()
      ORDER BY con.conname, ck.ord
    `
      .execute(executor)
      .then((result) => result.rows),
    tableNames,
  );
  return assembleTables(tableNames, columns, primaryKeys, foreignKeys);
}

async function loadOrgTableNames(
  executor: OrgExecutor,
  includeTables?: ReadonlySet<string>,
): Promise<Set<string>> {
  const orgScoped = await sql<{ table_name: string }>`
    SELECT DISTINCT table_name
    FROM information_schema.columns
    WHERE table_schema = current_schema() AND column_name = 'org_id'
  `.execute(executor);
  const registry = await sql<{ table_name: string }>`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = current_schema()
      AND table_name = 'orgs'
      AND table_type = 'BASE TABLE'
  `.execute(executor);
  const tableNames = new Set<string>(orgScoped.rows.map((row) => row.table_name));
  for (const row of registry.rows) {
    tableNames.add(row.table_name);
  }
  if (includeTables === undefined) {
    return tableNames;
  }
  for (const tableName of [...tableNames]) {
    if (!includeTables.has(tableName)) {
      tableNames.delete(tableName);
    }
  }
  return tableNames;
}

function groupColumns(
  rows: readonly PgColumnRow[],
  tableNames: ReadonlySet<string>,
): Map<string, Map<string, PgColumnMeta>> {
  const columnsByTable = new Map<string, Map<string, PgColumnMeta>>();
  for (const tableName of tableNames) {
    columnsByTable.set(tableName, new Map());
  }
  for (const row of rows) {
    const columns = columnsByTable.get(row.table_name);
    if (columns === undefined) {
      continue;
    }
    columns.set(row.column_name, {
      name: row.column_name,
      dataType: row.data_type,
      nullable: row.is_nullable === 'YES',
      generated: row.is_generated === 'ALWAYS',
      defaultValue: row.column_default,
    });
  }
  return columnsByTable;
}

function groupPrimaryKeys(
  rows: readonly PgPrimaryKeyRow[],
  tableNames: ReadonlySet<string>,
): Map<string, string[]> {
  const primaryKeys = new Map<string, string[]>();
  for (const row of rows) {
    if (!tableNames.has(row.table_name)) {
      continue;
    }
    const columns = primaryKeys.get(row.table_name) ?? [];
    columns.push(row.column_name);
    primaryKeys.set(row.table_name, columns);
  }
  return primaryKeys;
}

function groupForeignKeys(
  rows: readonly PgForeignKeyRow[],
  tableNames: ReadonlySet<string>,
): Map<string, MutableForeignKey[]> {
  const grouped = new Map<string, MutableForeignKey[]>();
  for (const row of rows) {
    if (!tableNames.has(row.table_name)) {
      continue;
    }
    const foreignKeys = grouped.get(row.table_name) ?? [];
    const key = `${row.table_name}:${row.name}`;
    const existing = foreignKeys.find((foreignKey) => foreignKey.key === key);
    if (existing === undefined) {
      foreignKeys.push({
        key,
        parentTable: row.parent_table,
        columns: [row.column_name],
      });
      grouped.set(row.table_name, foreignKeys);
      continue;
    }
    existing.columns.push(row.column_name);
  }
  return grouped;
}

function assembleTables(
  tableNames: ReadonlySet<string>,
  columnsByTable: ReadonlyMap<string, ReadonlyMap<string, PgColumnMeta>>,
  primaryKeys: ReadonlyMap<string, readonly string[]>,
  foreignKeys: ReadonlyMap<string, readonly MutableForeignKey[]>,
): ReadonlyMap<string, PgTableMeta> {
  const tables = new Map<string, PgTableMeta>();
  for (const tableName of tableNames) {
    const columns = columnsByTable.get(tableName);
    if (columns === undefined || columns.size === 0) {
      continue;
    }
    tables.set(tableName, {
      name: tableName,
      columns,
      primaryKey: primaryKeys.get(tableName) ?? [],
      foreignKeys: (foreignKeys.get(tableName) ?? []).map((foreignKey) => ({
        parentTable: foreignKey.parentTable,
        columns: foreignKey.columns,
      })),
    });
  }
  return tables;
}
