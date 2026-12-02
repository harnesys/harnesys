import type { Database, SQLQueryBindings } from 'bun:sqlite';
import type { CompiledQuery, DatabaseConnection, QueryResult } from 'kysely';

function bindingsOf(compiledQuery: CompiledQuery): SQLQueryBindings[] {
  return compiledQuery.parameters as SQLQueryBindings[];
}

export class BunSqliteConnection implements DatabaseConnection {
  constructor(private readonly sqlite: Database) {}

  async executeQuery<R>(compiledQuery: CompiledQuery): Promise<QueryResult<R>> {
    const statement = this.sqlite.prepare(compiledQuery.sql);
    try {
      if (statement.columnNames.length > 0) {
        return { rows: statement.all(...bindingsOf(compiledQuery)) as R[] };
      }
      const { changes, lastInsertRowid } = statement.run(...bindingsOf(compiledQuery));
      return {
        rows: [],
        numAffectedRows: BigInt(changes),
        insertId: BigInt(lastInsertRowid),
      };
    } finally {
      statement.finalize();
    }
  }

  async *streamQuery<R>(compiledQuery: CompiledQuery): AsyncIterableIterator<QueryResult<R>> {
    const statement = this.sqlite.prepare(compiledQuery.sql);
    try {
      for (const row of statement.iterate(...bindingsOf(compiledQuery))) {
        yield { rows: [row as R] };
      }
    } finally {
      statement.finalize();
    }
  }
}
