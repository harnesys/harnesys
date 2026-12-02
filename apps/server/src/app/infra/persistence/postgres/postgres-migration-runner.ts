import { type Kysely, sql } from 'kysely';

export interface PostgresMigration {
  readonly version: string;
  readonly statements: readonly string[];
}

export async function runPostgresMigrations<DB>(
  database: Kysely<DB>,
  ledgerTable: string,
  lockName: string,
  migrations: readonly PostgresMigration[],
): Promise<void> {
  await database.transaction().execute(async (transaction) => {
    await sql`SELECT pg_advisory_xact_lock(hashtext(${lockName}))`.execute(transaction);
    await sql`
      CREATE TABLE IF NOT EXISTS ${sql.table(ledgerTable)} (
        version text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `.execute(transaction);
    const applied = await sql<{ version: string }>`
      SELECT version FROM ${sql.table(ledgerTable)}
    `.execute(transaction);
    const appliedVersions = new Set(applied.rows.map((row) => row.version));
    for (const migration of migrations) {
      if (appliedVersions.has(migration.version)) {
        continue;
      }
      for (const statement of migration.statements) {
        await sql.raw(statement).execute(transaction);
      }
      await sql`
        INSERT INTO ${sql.table(ledgerTable)} (version) VALUES (${migration.version})
      `.execute(transaction);
    }
  });
}
