import type { Database } from 'bun:sqlite';
import { quoteSqlIdentifier } from './org-sql-identifier.ts';

export interface SqliteForeignKeyMeta {
  readonly columns: readonly string[];
  readonly parentTable: string;
}

export interface SqliteTableMeta {
  readonly columns: readonly string[];
  readonly foreignKeys: readonly SqliteForeignKeyMeta[];
}

interface SqliteTableRow {
  readonly name: string;
  readonly sql: string | null;
}

interface SqliteColumnRow {
  readonly name: string;
}

interface SqliteForeignKeyRow {
  readonly id: number;
  readonly table: string;
  readonly from: string;
}

interface MutableForeignKey {
  readonly columns: string[];
  readonly parentTable: string;
}

export function loadSqliteArtifactCatalog(db: Database): ReadonlyMap<string, SqliteTableMeta> {
  const tableRows = db
    .query("SELECT name, sql FROM sqlite_master WHERE type = 'table'")
    .all() as SqliteTableRow[];
  const virtualTables = tableRows
    .filter((row) => row.sql?.startsWith('CREATE VIRTUAL TABLE') === true)
    .map((row) => row.name);
  const tables = new Map<string, SqliteTableMeta>();
  for (const row of tableRows) {
    if (isVirtualOrShadow(row.name, virtualTables)) {
      continue;
    }
    const quoted = quoteSqlIdentifier(row.name);
    const columns = db.query(`PRAGMA table_info(${quoted})`).all() as SqliteColumnRow[];
    const foreignKeys = db
      .query(`PRAGMA foreign_key_list(${quoted})`)
      .all() as SqliteForeignKeyRow[];
    tables.set(row.name, {
      columns: columns.map((column) => column.name),
      foreignKeys: groupForeignKeys(foreignKeys),
    });
  }
  return tables;
}

function isVirtualOrShadow(name: string, virtualTables: readonly string[]): boolean {
  if (name.startsWith('sqlite_') || virtualTables.includes(name)) {
    return true;
  }
  return virtualTables.some((virtualTable) => name.startsWith(`${virtualTable}_`));
}

function groupForeignKeys(rows: readonly SqliteForeignKeyRow[]): SqliteForeignKeyMeta[] {
  const grouped = new Map<number, MutableForeignKey>();
  for (const foreignKey of rows) {
    const entry = grouped.get(foreignKey.id) ?? {
      columns: [],
      parentTable: foreignKey.table,
    };
    entry.columns.push(foreignKey.from);
    grouped.set(foreignKey.id, entry);
  }
  return [...grouped.values()];
}
