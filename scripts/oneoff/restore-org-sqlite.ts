import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MachineOrgEntry } from '../../packages/contracts/src/index.ts';
import { OrgIdSchema } from '../../packages/contracts/src/index.ts';
import { Logger } from '../../packages/brix/src/index.ts';
import { AppConfigSchema } from '../../apps/server/src/config.schema.ts';
import { ExecutionProfileAdapter } from '../../apps/server/src/app/infra/execution-profile/execution-profile.adapter.ts';
import { HostFsLayoutAdapter } from '../../apps/server/src/app/infra/fs-layout/host-fs-layout.adapter.ts';
import { MachineConfigAdapter } from '../../apps/server/src/app/infra/machine-json/machine-config.adapter.ts';
import { OrgMachineStoreAdapter } from '../../apps/server/src/app/infra/machine-json/org-machine-store.adapter.ts';
import { NodeRepositoryAdapter } from '../../apps/server/src/app/infra/org-sqlite/node-repository.adapter.ts';
import {
  countPostgresOrgRows,
  readOrgArtifact,
} from '../../apps/server/src/app/infra/org-snapshot/org-artifact-reader.ts';
import {
  rebuildVectorsFromChunks,
  type VectorRebuildReport,
} from '../../apps/server/src/app/infra/persistence/knowledge/knowledge-vector-rebuild.ts';
import { OrgDbAdapter } from '../../apps/server/src/app/infra/persistence/org-db.adapter.ts';
import { PostgresPersistenceProvider } from '../../apps/server/src/app/infra/persistence/postgres/postgres-persistence-provider.ts';
import { transactionExecutorOf } from '../../apps/server/src/app/infra/persistence/transaction/active-org-transaction.ts';
import { OrgTransactionStore } from '../../apps/server/src/app/infra/persistence/transaction/org-transaction.store.ts';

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
    'HARNESYS_HOME selects the home that receives the org registration (default ~/.harnesys).',
    'The artifact is a SQLite org.db exported by Harnesys. Rows are written to the target',
    'Postgres org in one transaction. --replace clears an existing target org first. The import',
    'rebinds the imported relay node and host-bound sources to this host, bootstraps the org,',
    'creates the local execution profile, registers the org in machine.json, and rebuilds',
    'knowledge vectors from the imported chunk embeddings.',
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
  if (!OrgIdSchema.safeParse(args.org).success) {
    throw new Error(`--org must be a UUID: ${args.org}`);
  }
  if (!existsSync(args.file)) {
    throw new Error(`Artifact not found: ${args.file}`);
  }
  const config = AppConfigSchema.parse({
    server: {},
    app: { name: 'Harnesys', version: 'oneoff-restore' },
    storage: { mode: 'postgres', databaseUrl: databaseUrl() },
    harnesys: { home: process.env.HARNESYS_HOME?.trim() ?? '' },
  });
  const layout = new HostFsLayoutAdapter(config);
  if (!existsSync(layout.configPath()) && !existsSync(layout.machinePath())) {
    throw new Error(
      `HARNESYS_HOME ${layout.home()} has no config.json or machine.json; ` +
        'start the target server once or point HARNESYS_HOME at its home',
    );
  }
  const machineConfig = new MachineConfigAdapter(layout, config);
  const machineStore = new OrgMachineStoreAdapter(layout);
  const provider = new PostgresPersistenceProvider(config);
  const transactions = new OrgTransactionStore(provider, new ScriptLogger());
  const orgDb = new OrgDbAdapter(
    layout,
    machineConfig,
    provider,
    transactions,
    new NodeRepositoryAdapter(layout, provider),
    new ScriptLogger(),
  );
  const profiles = new ExecutionProfileAdapter(provider, transactions);
  try {
    const session = await provider.openOrg(args.org);
    const existing = await countPostgresOrgRows(session.kysely, args.org);
    if (existing > 0 && !args.replace) {
      throw new Error(
        `Target org ${args.org} already has ${existing} rows; pass --replace to clear it first`,
      );
    }
    const host = machineConfig.get();
    const report = await transactions.runInTransaction(args.org, async () => {
      const executor = transactionExecutorOf(args.org);
      if (executor === undefined) {
        throw new Error('the import transaction is not active');
      }
      const imported = await readOrgArtifact(executor, args.org, args.file, {
        replace: args.replace,
      });
      await orgDb.bootstrapForImport(args.org, imported.sourceOrgName);
      await profiles.ensureLocalDefault(args.org, host.id);
      return imported;
    });
    const machine: MachineOrgEntry = {
      orgId: report.orgId,
      name: report.sourceOrgName,
      description: '',
      role: 'relay',
    };
    machineStore.upsert(machine);
    if (machineStore.getActive() === null) {
      machineStore.setActive(machine.orgId);
    }
    let vectors: VectorRebuildReport | null = null;
    try {
      vectors = await transactions.runInTransaction(args.org, async () => {
        const executor = transactionExecutorOf(args.org);
        if (executor === undefined) {
          throw new Error('the vector rebuild transaction is not active');
        }
        return rebuildVectorsFromChunks(executor, args.org);
      });
    } catch (error) {
      process.stderr.write(
        `warning: knowledge vector rebuild failed: ${
          error instanceof Error ? error.message : String(error)
        }\n`,
      );
    }
    if (vectors !== null && vectors.missing > 0) {
      process.stderr.write(
        `warning: ${vectors.missing} vector chunks have no stored embedding; run a source reindex in the UI\n`,
      );
    }
    process.stdout.write(
      `${JSON.stringify(
        {
          sourceOrgId: report.sourceOrgId,
          sourceOrgName: report.sourceOrgName,
          targetOrgId: report.orgId,
          tables: report.tables,
          rows: report.tables.reduce((total, table) => total + table.rows, 0),
          skippedArtifactTables: report.skippedArtifactTables,
          artifact: {
            sizeBytes: report.artifact.sizeBytes,
            sha256: report.artifact.sha256,
            integrity: report.artifact.integrity,
            foreignKeys: report.artifact.foreignKeys,
            schemaVersion:
              report.artifact.schemaVersion ??
              'unavailable (SQLite artifacts carry no schema ledger)',
          },
          vectors,
          machine,
        },
        null,
        2,
      )}\n`,
    );
  } finally {
    await provider.onModuleDestroy();
  }
}

class ScriptLogger extends Logger {
  child(): Logger {
    return this;
  }

  info(): void {}

  debug(): void {}

  warn(): void {}

  error(obj: object, msg: string): void {
    process.stderr.write(`${msg} ${JSON.stringify(obj)}\n`);
  }
}

try {
  await main();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
