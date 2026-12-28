import { Database } from 'bun:sqlite';
import { Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely';
import { ensureIdentitySchema } from '../../identity-sqlite/identity-sql.ts';
import { ensureMachineSchema } from '../../machine-sqlite/machine-sql.ts';
import { runOrgMigrations } from '../../org-sqlite/org-migrations.ts';
import { ensureOrgSchema } from '../../org-sqlite/org-sql-ensure.ts';
import type { IdentityDB } from '../schema/identity-db.ts';
import type { MachineDB } from '../schema/machine-db.ts';
import { migrateIdentitySchema } from './postgres-identity-migrations.ts';
import { migrateMachineSchema } from './postgres-machine-migrations.ts';
import { ORG_SCHEMA_MIGRATIONS } from './postgres-migrations.ts';
import {
  CREATE_INDEX_RE,
  type IndexSpec,
  normalizeExpr,
  normalizeWhere,
  parsePostgresStatements,
  type SchemaSnapshot,
  type UniqueKeySpec,
} from './sqlite-postgres-ddl-parser.fixture.ts';

export { parsePostgresStatements, type SchemaSnapshot, type UniqueKeySpec };

function splitTopLevelCsv(raw: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of raw) {
    if (ch === '(') {
      depth += 1;
      current += ch;
    } else if (ch === ')') {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.length > 0) {
    parts.push(current);
  }
  return parts;
}

export function canonicalUniqueSignature(
  spec: Pick<UniqueKeySpec, 'table' | 'columns' | 'where'>,
  normalizeOrgPrefix: boolean,
): string {
  const parts = splitTopLevelCsv(spec.columns);
  const filtered = normalizeOrgPrefix ? parts.filter((part) => part !== 'org_id') : parts;
  const cols = [...filtered].sort((left, right) => left.localeCompare(right)).join(',');
  return `${spec.table}|${cols}|${spec.where ?? ''}`;
}

export function inspectSqliteSchema(init: (db: Database) => void): SchemaSnapshot {
  const db = new Database(':memory:');
  try {
    init(db);
    const tables = readSqliteTables(db);
    const { uniqueKeys, indexes } = readSqliteIndexes(db, tables);
    return { tables, uniqueKeys, indexes };
  } finally {
    db.close();
  }
}

function readSqliteTables(db: Database): Map<string, Set<string>> {
  const rows = db.query("SELECT name, sql FROM sqlite_master WHERE type = 'table'").all() as Array<{
    name: string;
    sql: string | null;
  }>;
  const virtuals = rows
    .filter((row) => row.sql?.startsWith('CREATE VIRTUAL TABLE') === true)
    .map((row) => row.name);
  const tables = new Map<string, Set<string>>();
  for (const row of rows) {
    const isShadow = virtuals.some((virtualTable) => row.name.startsWith(`${virtualTable}_`));
    if (row.name.startsWith('sqlite_') || virtuals.includes(row.name) || isShadow) {
      continue;
    }
    const cols = db.query(`PRAGMA table_info("${row.name}")`).all() as Array<{ name: string }>;
    tables.set(row.name, new Set(cols.map((column) => column.name)));
  }
  return tables;
}

function buildSqliteIndexSpec(
  db: Database,
  table: string,
  item: { name: string; unique: number },
  rawSql: string | undefined,
): IndexSpec {
  const parsed = rawSql !== undefined ? CREATE_INDEX_RE.exec(rawSql) : null;
  const cols =
    parsed !== null
      ? normalizeExpr(parsed[4] ?? '')
      : normalizeExpr(
          (db.query(`PRAGMA index_info("${item.name}")`).all() as Array<{ name: string | null }>)
            .map((column) => column.name ?? '')
            .join(','),
        );
  return {
    name: item.name,
    table,
    columns: cols,
    where: parsed !== null ? normalizeWhere(parsed[5]) : null,
    unique: item.unique === 1,
  };
}

function readSqliteIndexes(
  db: Database,
  tables: ReadonlyMap<string, ReadonlySet<string>>,
): { uniqueKeys: UniqueKeySpec[]; indexes: Map<string, IndexSpec> } {
  const indexes = new Map<string, IndexSpec>();
  const uniqueKeys: UniqueKeySpec[] = [];
  const masterRows = db
    .query("SELECT name, sql FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL")
    .all() as Array<{ name: string; sql: string }>;
  const sqlByName = new Map(masterRows.map((row) => [row.name, row.sql]));
  for (const table of tables.keys()) {
    const list = db.query(`PRAGMA index_list("${table}")`).all() as Array<{
      name: string;
      unique: number;
    }>;
    for (const item of list) {
      const rawSql = sqlByName.get(item.name);
      const spec = buildSqliteIndexSpec(db, table, item, rawSql);
      if (rawSql !== undefined) {
        indexes.set(item.name, spec);
      }
      if (spec.unique) {
        uniqueKeys.push(spec);
      }
    }
  }
  return { uniqueKeys, indexes };
}

async function capturePostgresMigrationSql<DB>(
  run: (db: Kysely<DB>) => Promise<void>,
): Promise<string[]> {
  const captured: string[] = [];
  const connection = {
    executeQuery: async <R>(compiled: { sql: string }) => {
      captured.push(compiled.sql);
      return { rows: [] as R[] };
    },
    streamQuery: async function* <R>(): AsyncIterableIterator<{ rows: R[] }> {},
  };
  const db = new Kysely<DB>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => ({
        init: async () => undefined,
        acquireConnection: async () => connection,
        beginTransaction: async () => undefined,
        commitTransaction: async () => undefined,
        rollbackTransaction: async () => undefined,
        releaseConnection: async () => undefined,
        destroy: async () => undefined,
      }),
      createIntrospector: (instance) => new PostgresIntrospector(instance),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
  });
  await run(db);
  return captured;
}

export function loadOrgSqliteSnapshot(): SchemaSnapshot {
  return inspectSqliteSchema((db) => {
    ensureOrgSchema(
      (statement) => db.exec(statement),
      (statement) => db.query(statement).all() as Array<{ name: string }>,
      'org-parity',
    );
    runOrgMigrations(db, 'org-parity', []);
  });
}

export function loadOrgPostgresSnapshot(): SchemaSnapshot {
  return parsePostgresStatements(
    ORG_SCHEMA_MIGRATIONS.flatMap((migration) => migration.statements),
  );
}

export function loadIdentitySqliteSnapshot(): SchemaSnapshot {
  return inspectSqliteSchema((db) => {
    ensureIdentitySchema(
      (statement) => db.exec(statement),
      (statement) => db.query(statement).all() as Array<{ name: string }>,
    );
  });
}

export async function loadIdentityPostgresSnapshot(): Promise<SchemaSnapshot> {
  const statements = await capturePostgresMigrationSql<IdentityDB>((db) =>
    migrateIdentitySchema(db),
  );
  return parsePostgresStatements(
    statements.filter((stmt) => !stmt.includes('identity_schema_migrations')),
  );
}

export function loadMachineSqliteSnapshot(): SchemaSnapshot {
  return inspectSqliteSchema((db) => {
    ensureMachineSchema((statement) => db.exec(statement));
  });
}

export async function loadMachinePostgresSnapshot(): Promise<SchemaSnapshot> {
  const statements = await capturePostgresMigrationSql<MachineDB>((db) => migrateMachineSchema(db));
  return parsePostgresStatements(
    statements.filter((stmt) => !stmt.includes('machine_schema_migrations')),
  );
}
