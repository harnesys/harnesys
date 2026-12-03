import type { PgColumnMeta, PgTableMeta } from './org-postgres-catalog.ts';
import type { SqliteTableMeta } from './org-sqlite-catalog.ts';

export interface OrgTransferTable {
  readonly name: string;
  readonly sqliteColumns: readonly string[];
  readonly postgresColumns: ReadonlyMap<string, PgColumnMeta>;
  readonly primaryKey: readonly string[];
  readonly selfReferences: readonly (readonly string[])[];
}

export interface OrgTransferPlan {
  readonly tables: readonly OrgTransferTable[];
  readonly artifactOnlyTables: readonly string[];
}

export interface OrgCleanupTable {
  readonly name: string;
  readonly scope: 'id' | 'org_id';
}

export function planOrgTransfer(
  postgres: ReadonlyMap<string, PgTableMeta>,
  sqlite: ReadonlyMap<string, SqliteTableMeta>,
): OrgTransferPlan {
  const included = new Set<string>();
  const artifactOnlyTables: string[] = [];
  for (const name of sqlite.keys()) {
    if (postgres.has(name)) {
      included.add(name);
    } else {
      artifactOnlyTables.push(name);
    }
  }
  artifactOnlyTables.sort();

  const dependencies = new Map<string, Set<string>>();
  const tablesByName = new Map<string, OrgTransferTable>();
  for (const name of included) {
    const pgTable = postgres.get(name);
    const sqliteTable = sqlite.get(name);
    if (pgTable === undefined || sqliteTable === undefined) {
      continue;
    }
    const { tableDependencies, selfReferences } = collectForeignKeyRules(
      pgTable,
      sqliteTable,
      included,
    );
    dependencies.set(name, tableDependencies);
    tablesByName.set(name, {
      name,
      sqliteColumns: sqliteTable.columns,
      postgresColumns: pgTable.columns,
      primaryKey: pgTable.primaryKey,
      selfReferences,
    });
  }

  const tables = orderTables(dependencies).map((name) => {
    const table = tablesByName.get(name);
    if (table === undefined) {
      throw new Error(`org table ${name} missing from the transfer catalog`);
    }
    return table;
  });
  return { tables, artifactOnlyTables };
}

export function planOrgCleanup(
  postgres: ReadonlyMap<string, PgTableMeta>,
): readonly OrgCleanupTable[] {
  const dependencies = new Map<string, Set<string>>();
  for (const [name, table] of postgres) {
    const parents = new Set<string>();
    for (const foreignKey of table.foreignKeys) {
      if (foreignKey.parentTable !== name && postgres.has(foreignKey.parentTable)) {
        parents.add(foreignKey.parentTable);
      }
    }
    dependencies.set(name, parents);
  }
  return orderTables(dependencies)
    .reverse()
    .map(
      (name): OrgCleanupTable => ({
        name,
        scope: name === 'orgs' ? 'id' : 'org_id',
      }),
    );
}

function collectForeignKeyRules(
  pgTable: PgTableMeta,
  sqliteTable: SqliteTableMeta,
  included: ReadonlySet<string>,
): { tableDependencies: Set<string>; selfReferences: readonly (readonly string[])[] } {
  const tableDependencies = new Set<string>();
  const selfReferences: string[][] = [];
  collectForeignKeys({
    foreignKeys: pgTable.foreignKeys,
    tableName: pgTable.name,
    primaryKey: pgTable.primaryKey,
    included,
    tableDependencies,
    selfReferences,
  });
  collectForeignKeys({
    foreignKeys: sqliteTable.foreignKeys,
    tableName: pgTable.name,
    primaryKey: pgTable.primaryKey,
    included,
    tableDependencies,
    selfReferences,
  });
  return {
    tableDependencies,
    selfReferences: selfReferences.filter((columns) => columns.length > 0),
  };
}

interface ForeignKeyShape {
  readonly columns: readonly string[];
  readonly parentTable: string;
}

interface CollectForeignKeysInput {
  readonly foreignKeys: readonly ForeignKeyShape[];
  readonly tableName: string;
  readonly primaryKey: readonly string[];
  readonly included: ReadonlySet<string>;
  readonly tableDependencies: Set<string>;
  readonly selfReferences: string[][];
}

function collectForeignKeys(input: CollectForeignKeysInput): void {
  for (const foreignKey of input.foreignKeys) {
    if (foreignKey.parentTable === input.tableName) {
      input.selfReferences.push(
        foreignKey.columns.filter((column) => !input.primaryKey.includes(column)),
      );
    } else if (input.included.has(foreignKey.parentTable)) {
      input.tableDependencies.add(foreignKey.parentTable);
    }
  }
}

function orderTables(dependencies: ReadonlyMap<string, ReadonlySet<string>>): string[] {
  const remaining = new Map<string, Set<string>>();
  for (const [name, parents] of dependencies) {
    remaining.set(name, new Set(parents));
  }
  const children = invertDependencies(dependencies);
  const ready = readyTables(remaining);
  const order: string[] = [];
  while (ready.length > 0) {
    const name = ready.shift();
    if (name === undefined) {
      break;
    }
    order.push(name);
    releaseChildren(name, children, remaining, ready);
  }
  if (order.length !== dependencies.size) {
    const blocked = [...remaining.keys()].sort();
    throw new Error(`org table foreign-key cycle: ${blocked.join(', ')}`);
  }
  return order;
}

function invertDependencies(
  dependencies: ReadonlyMap<string, ReadonlySet<string>>,
): Map<string, string[]> {
  const children = new Map<string, string[]>();
  for (const [name, parents] of dependencies) {
    for (const parent of parents) {
      const list = children.get(parent) ?? [];
      list.push(name);
      children.set(parent, list);
    }
  }
  return children;
}

function readyTables(remaining: ReadonlyMap<string, ReadonlySet<string>>): string[] {
  return [...remaining.entries()]
    .filter(([, parents]) => parents.size === 0)
    .map(([name]) => name)
    .sort();
}

function releaseChildren(
  name: string,
  children: ReadonlyMap<string, readonly string[]>,
  remaining: Map<string, Set<string>>,
  ready: string[],
): void {
  for (const child of children.get(name) ?? []) {
    const parents = remaining.get(child);
    if (parents === undefined) {
      continue;
    }
    parents.delete(name);
    if (parents.size === 0) {
      remaining.delete(child);
      ready.push(child);
    }
  }
  ready.sort();
}
