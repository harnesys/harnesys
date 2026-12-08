import { HttpException } from '@harnesys/brix';
import { type Kysely, sql } from 'kysely';

export interface PostgresMigration {
  readonly version: string;
  readonly statements: readonly string[];
  readonly run?: (database: Kysely<Record<string, unknown>>) => Promise<void>;
}

function assertUniqueMigrationVersions(migrations: readonly PostgresMigration[]): void {
  const versions = new Set<string>();
  for (const migration of migrations) {
    if (versions.has(migration.version)) {
      throw new Error(`duplicate postgres migration version: ${migration.version}`);
    }
    versions.add(migration.version);
  }
}

export async function runPostgresMigrations<DB>(
  database: Kysely<DB>,
  ledgerTable: string,
  lockName: string,
  migrations: readonly PostgresMigration[],
): Promise<void> {
  assertUniqueMigrationVersions(migrations);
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
    const supportedVersion = migrations
      .map((migration) => migration.version)
      .sort()
      .at(-1);
    const storedVersion = [...appliedVersions].sort().at(-1);
    if (
      storedVersion !== undefined &&
      supportedVersion !== undefined &&
      storedVersion > supportedVersion
    ) {
      throw new HttpException(
        503,
        'ORG_SCHEMA_VERSION_UNSUPPORTED',
        `database schema version ${storedVersion} is newer than this server supports (${supportedVersion}); update Harnesys before serving this database`,
        { storedVersion, supportedVersion },
      );
    }
    for (const migration of migrations) {
      if (appliedVersions.has(migration.version)) {
        continue;
      }
      if (migration.run !== undefined) {
        await migration.run(transaction as never);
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
