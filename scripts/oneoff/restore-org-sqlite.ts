import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AppConfigSchema } from '../../apps/server/src/config.schema.ts';
import { countPostgresOrgRows, readOrgArtifact } from '../../apps/server/src/app/infra/org-snapshot/org-artifact-reader.ts';
import { PostgresPersistenceProvider } from '../../apps/server/src/app/infra/persistence/postgres/postgres-persistence-provider.ts';

interface RestoreArgs {
  readonly file: string;
  readonly org: string;
  readonly replace: boolean;
}

function usage(): string {
  return [
    'Usage: bun scripts/oneoff/restore-org-sqlite.ts --file ./org.db --org <id> [--replace]',
    '',
    'DATABASE_URL is read from the environment, .env beside this script, or the current directory.',
    'The artifact is a SQLite org.db exported by Harnesys. Rows are written to the target',
    'Postgres org in one transaction. --replace clears an existing target org first.',
  ].join('\n');
}

function parseArgs(argv: readonly string[]): RestoreArgs {
  let file = '';
  let org = '';
  let replace = false;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--file') {
      file = argv[index + 1] ?? '';
      index += 1;
    } else if (argument === '--org') {
      org = argv[index + 1] ?? '';
      index += 1;
    } else if (argument === '--replace') {
      replace = true;
    } else if (argument === '--help' || argument === '-h') {
      process.stdout.write(`${usage()}\n`);
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }
  if (!file || !org) {
    throw new Error(usage());
  }
  return { file, org, replace };
}

function databaseUrl(): string {
  const fromEnvironment = process.env.DATABASE_URL?.trim() ?? '';
  if (fromEnvironment !== '') {
    return fromEnvironment;
  }
  for (const path of [join(import.meta.dir, '.env'), join(process.cwd(), '.env')]) {
    const value = readDatabaseUrl(path);
    if (value !== undefined) {
      return value;
    }
  }
  throw new Error('DATABASE_URL is not set');
}

function readDatabaseUrl(path: string): string | undefined {
  if (!existsSync(path)) {
    return undefined;
  }
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const separator = trimmed.indexOf('=');
    if (separator < 0 || trimmed.slice(0, separator).trim() !== 'DATABASE_URL') {
      continue;
    }
    return trimmed
      .slice(separator + 1)
      .trim()
      .replaceAll(/^["']|["']$/g, '');
  }
  return undefined;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (!existsSync(args.file)) {
    throw new Error(`Artifact not found: ${args.file}`);
  }
  const config = AppConfigSchema.parse({
    server: {},
    app: { name: 'Harnesys', version: 'oneoff-restore' },
    storage: { mode: 'postgres', databaseUrl: databaseUrl() },
  });
  const provider = new PostgresPersistenceProvider(config);
  try {
    const session = await provider.openOrg(args.org);
    const existing = await countPostgresOrgRows(session.kysely, args.org);
    if (existing > 0 && !args.replace) {
      throw new Error(
        `Target org ${args.org} already has ${existing} rows; pass --replace to clear it first`,
      );
    }
    const report = await session.kysely
      .transaction()
      .execute((transaction) =>
        readOrgArtifact(transaction, args.org, args.file, { replace: args.replace }),
      );
    const rows = report.tables.reduce((total, table) => total + table.rows, 0);
    process.stdout.write(
      `${JSON.stringify(
        {
          sourceOrgId: report.sourceOrgId,
          targetOrgId: report.orgId,
          tables: report.tables,
          rows,
          skippedArtifactTables: report.skippedArtifactTables,
        },
        null,
        2,
      )}\n`,
    );
  } finally {
    await provider.onModuleDestroy();
  }
}

try {
  await main();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
