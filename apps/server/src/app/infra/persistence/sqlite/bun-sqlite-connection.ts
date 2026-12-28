import type { Database, SQLQueryBindings, Statement } from 'bun:sqlite';
import type { CompiledQuery, DatabaseConnection, QueryResult } from 'kysely';

const DEFAULT_MAX_STATEMENTS = 256;

interface CachedStatement {
  readonly statement: Statement;
  readonly returnsRows: boolean;
}

function bindingsOf(compiledQuery: CompiledQuery): SQLQueryBindings[] {
  return compiledQuery.parameters as SQLQueryBindings[];
}

function safeFinalize(statement: Statement): void {
  try {
    statement.finalize();
  } catch {
    // Ignore statements already finalized during shutdown or error recovery.
  }
}

export class BunSqliteConnection implements DatabaseConnection {
  private readonly statements = new Map<string, CachedStatement>();

  constructor(
    private readonly sqlite: Database,
    private readonly maxStatements = DEFAULT_MAX_STATEMENTS,
  ) {}

  get cachedStatementCount(): number {
    return this.statements.size;
  }

  async executeQuery<R>(compiledQuery: CompiledQuery): Promise<QueryResult<R>> {
    const entry = this.acquireStatement(compiledQuery.sql);
    const cached = this.maxStatements > 0;
    try {
      if (entry.returnsRows) {
        return { rows: entry.statement.all(...bindingsOf(compiledQuery)) as R[] };
      }
      const { changes, lastInsertRowid } = entry.statement.run(...bindingsOf(compiledQuery));
      return {
        rows: [],
        numAffectedRows: BigInt(changes),
        insertId: BigInt(lastInsertRowid),
      };
    } catch (error) {
      if (cached) {
        if (this.statements.get(compiledQuery.sql) === entry) {
          this.statements.delete(compiledQuery.sql);
        }
        safeFinalize(entry.statement);
      }
      throw error;
    } finally {
      if (!cached) {
        safeFinalize(entry.statement);
      }
    }
  }

  async *streamQuery<R>(compiledQuery: CompiledQuery): AsyncIterableIterator<QueryResult<R>> {
    const statement = this.sqlite.prepare(compiledQuery.sql);
    try {
      for (const row of statement.iterate(...bindingsOf(compiledQuery))) {
        yield { rows: [row as R] };
      }
    } finally {
      safeFinalize(statement);
    }
  }

  dispose(): void {
    for (const entry of this.statements.values()) {
      safeFinalize(entry.statement);
    }
    this.statements.clear();
  }

  private acquireStatement(sql: string): CachedStatement {
    const existing = this.statements.get(sql);
    if (existing !== undefined) {
      this.statements.delete(sql);
      this.statements.set(sql, existing);
      return existing;
    }
    const statement = this.sqlite.prepare(sql);
    const entry: CachedStatement = {
      statement,
      returnsRows: statement.columnNames.length > 0,
    };
    if (this.maxStatements > 0) {
      if (this.statements.size >= this.maxStatements) {
        const oldestKey = this.statements.keys().next().value;
        if (oldestKey !== undefined) {
          const evicted = this.statements.get(oldestKey);
          this.statements.delete(oldestKey);
          if (evicted !== undefined) {
            safeFinalize(evicted.statement);
          }
        }
      }
      this.statements.set(sql, entry);
    }
    return entry;
  }
}
