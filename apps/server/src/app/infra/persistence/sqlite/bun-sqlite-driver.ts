import type { Database } from 'bun:sqlite';
import type { DatabaseConnection, Driver } from 'kysely';
import { CompiledQuery } from 'kysely';
import { BunSqliteConnection } from './bun-sqlite-connection.ts';

function savepointSql(command: string, name: string): string {
  const identifier = `"kysely_${name.replaceAll('"', '""')}"`;
  return `${command} ${identifier}`;
}

export class BunSqliteDriver implements Driver {
  private readonly connection: BunSqliteConnection;

  constructor(sqlite: Database) {
    this.connection = new BunSqliteConnection(sqlite);
  }

  async init(): Promise<void> {}

  async acquireConnection(): Promise<DatabaseConnection> {
    return this.connection;
  }

  async beginTransaction(connection: DatabaseConnection): Promise<void> {
    await connection.executeQuery(CompiledQuery.raw('BEGIN IMMEDIATE'));
  }

  async commitTransaction(connection: DatabaseConnection): Promise<void> {
    await connection.executeQuery(CompiledQuery.raw('COMMIT'));
  }

  async rollbackTransaction(connection: DatabaseConnection): Promise<void> {
    await connection.executeQuery(CompiledQuery.raw('ROLLBACK'));
  }

  async savepoint(connection: DatabaseConnection, savepointName: string): Promise<void> {
    await connection.executeQuery(CompiledQuery.raw(savepointSql('SAVEPOINT', savepointName)));
  }

  async rollbackToSavepoint(connection: DatabaseConnection, savepointName: string): Promise<void> {
    await connection.executeQuery(
      CompiledQuery.raw(savepointSql('ROLLBACK TO SAVEPOINT', savepointName)),
    );
  }

  async releaseSavepoint(connection: DatabaseConnection, savepointName: string): Promise<void> {
    await connection.executeQuery(
      CompiledQuery.raw(savepointSql('RELEASE SAVEPOINT', savepointName)),
    );
  }

  async releaseConnection(): Promise<void> {}

  async destroy(): Promise<void> {
    this.connection.dispose();
  }
}
