import type { Database } from 'bun:sqlite';
import type { DatabaseIntrospector, Dialect, DialectAdapter, Driver, QueryCompiler } from 'kysely';
import { Kysely, SqliteAdapter, SqliteIntrospector, SqliteQueryCompiler } from 'kysely';
import { BunSqliteDriver } from './bun-sqlite-driver.ts';

export function createBunSqliteKysely<DB>(sqlite: Database): Kysely<DB> {
  return new Kysely<DB>({ dialect: new BunSqliteDialect(sqlite) });
}

export class BunSqliteDialect implements Dialect {
  constructor(private readonly sqlite: Database) {}

  createDriver(): Driver {
    return new BunSqliteDriver(this.sqlite);
  }

  createQueryCompiler(): QueryCompiler {
    return new SqliteQueryCompiler();
  }

  createAdapter(): DialectAdapter {
    return new SqliteAdapter();
  }

  createIntrospector(db: Kysely<unknown>): DatabaseIntrospector {
    return new SqliteIntrospector(db);
  }
}
