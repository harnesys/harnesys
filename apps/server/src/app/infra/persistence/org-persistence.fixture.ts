import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AppConfig } from '../../../config.schema.ts';
import { AppConfigSchema } from '../../../config.schema.ts';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { HostFsLayoutAdapter } from '../fs-layout/host-fs-layout.adapter.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { PostgresPersistenceProvider } from '../persistence/postgres/postgres-persistence-provider.ts';
import {
  DATABASE_URL,
  postgresConfig,
  RUN_POSTGRES,
} from '../persistence/postgres/postgres-run-path.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';

export { DATABASE_URL, RUN_POSTGRES };

export interface PersistenceHarness {
  provider: PersistenceProvider;
  orgId(label: string): string;
  close(): Promise<void>;
}

function configAt(home: string): AppConfig {
  return AppConfigSchema.parse({
    server: {},
    app: { name: 'Harnesys', version: 'test' },
    harnesys: { home },
  });
}

export function sqliteLayout(home: string): HostFsLayoutPort {
  return new HostFsLayoutAdapter(configAt(home));
}

export function sqliteHarness(home: string): PersistenceHarness {
  mkdirSync(home, { recursive: true });
  const provider = new SqlitePersistenceProvider(sqliteLayout(home));
  return {
    provider,
    orgId: (label) => `sqlite-${label}-${crypto.randomUUID()}`,
    close: async () => {
      rmSync(home, { recursive: true, force: true });
    },
  };
}

export function postgresHarness(): PersistenceHarness {
  const provider = new PostgresPersistenceProvider(postgresConfig(DATABASE_URL));
  return {
    provider,
    orgId: (label) => `pg-${label}-${crypto.randomUUID()}`,
    close: async () => {
      await provider.onModuleDestroy();
    },
  };
}

export async function removeOrgRows(
  provider: PersistenceProvider,
  orgIds: readonly string[],
): Promise<void> {
  if (orgIds.length === 0) {
    return;
  }
  const session = await provider.openOrg(orgIds[0] ?? 'cleanup');
  const db = session.kysely;
  await db
    .deleteFrom('source_path_locks')
    .where('org_id', 'in', [...orgIds])
    .execute();
  await db
    .deleteFrom('source_backup_selection')
    .where('org_id', 'in', [...orgIds])
    .execute();
  await db
    .deleteFrom('source_materialization_projections')
    .where('org_id', 'in', [...orgIds])
    .execute();
  await db
    .deleteFrom('source_materializations')
    .where('org_id', 'in', [...orgIds])
    .execute();
  await db
    .deleteFrom('repository_worktrees')
    .where('org_id', 'in', [...orgIds])
    .execute();
  await db
    .deleteFrom('permission_rules')
    .where('org_id', 'in', [...orgIds])
    .execute();
  await db
    .deleteFrom('sources')
    .where('org_id', 'in', [...orgIds])
    .execute();
}

export function tempHome(label: string): string {
  return mkdtempSync(join(tmpdir(), `harnesys-${label}-`));
}
