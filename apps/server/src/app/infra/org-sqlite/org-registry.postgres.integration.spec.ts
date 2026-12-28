import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { AppConfigSchema } from '../../../config.schema.ts';
import { CreateRelayOrgUseCase } from '../../application/org-machine/create-relay-org.use-case.ts';
import { DeleteOrgUseCase } from '../../application/org-machine/delete-org.use-case.ts';
import { ListOrgsUseCase } from '../../application/org-machine/list-orgs.use-case.ts';
import { ExecutionProfileAdapter } from '../execution-profile/execution-profile.adapter.ts';
import { HostFsLayoutAdapter } from '../fs-layout/host-fs-layout.adapter.ts';
import { MachineConfigAdapter } from '../machine-json/machine-config.adapter.ts';
import { OrgMachineStoreAdapter } from '../machine-json/org-machine-store.adapter.ts';
import { OrgDbAdapter } from '../persistence/org-db.adapter.ts';
import { reconcileOrgRegistry } from '../persistence/org-registry.reconciler.ts';
import { PostgresPersistenceProvider } from '../persistence/postgres/postgres-persistence-provider.ts';
import {
  DATABASE_URL,
  RUN_POSTGRES,
  uniqueId,
} from '../persistence/postgres/postgres-run-path.fixture.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { NodeRepositoryAdapter } from './node-repository.adapter.ts';

const describePostgres = RUN_POSTGRES ? describe : describe.skip;

function quoteIdent(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

function schemaUrl(base: string, schema: string): string {
  const url = new URL(base);
  url.searchParams.set('options', `-c search_path=${schema}`);
  return url.toString();
}

describePostgres('org registry on Postgres', () => {
  const schema = `harnesys_org_registry_${crypto.randomUUID().replaceAll('-', '')}`;
  let admin: Pool;
  let home: string;
  let provider: PostgresPersistenceProvider;
  let layout: HostFsLayoutAdapter;
  let machineConfig: MachineConfigAdapter;
  let store: OrgMachineStoreAdapter;
  let orgDb: OrgDbAdapter;
  let profiles: ExecutionProfileAdapter;
  let logger: RecordingLogger;

  beforeAll(async () => {
    admin = new Pool({ connectionString: DATABASE_URL });
    await admin.query(`CREATE SCHEMA ${quoteIdent(schema)}`);
    home = mkdtempSync(join(tmpdir(), 'harnesys-org-registry-'));
    const config = AppConfigSchema.parse({
      server: {},
      app: { name: 'Harnesys', version: 'test' },
      storage: { mode: '', databaseUrl: schemaUrl(DATABASE_URL, schema) },
      harnesys: { home },
    });
    provider = new PostgresPersistenceProvider(config);
    layout = new HostFsLayoutAdapter(config);
    machineConfig = new MachineConfigAdapter(layout, config);
    store = new OrgMachineStoreAdapter(layout);
    logger = new RecordingLogger();
    const transactions = new OrgTransactionStore(provider, logger);
    orgDb = new OrgDbAdapter(
      layout,
      machineConfig,
      provider,
      transactions,
      new NodeRepositoryAdapter(layout, provider),
      logger,
    );
    profiles = new ExecutionProfileAdapter(provider, transactions);
  });

  afterAll(async () => {
    await provider?.onModuleDestroy();
    await admin?.query(`DROP SCHEMA IF EXISTS ${quoteIdent(schema)} CASCADE`);
    await admin?.end();
    if (home) {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test('create, idempotent bootstrap, reconcile, list and delete keep rows and cache aligned', async () => {
    const create = new CreateRelayOrgUseCase(
      store,
      orgDb,
      { execute: () => undefined } as never,
      { execute: () => undefined } as never,
      { execute: () => undefined } as never,
      profiles,
      machineConfig,
      { upsert: async () => undefined } as never,
      { load: async () => undefined } as never,
    );
    const entry = await create.execute({ name: 'Acme', userId: uniqueId('user') });
    const host = machineConfig.get();
    const session = await provider.openOrg(entry.orgId);

    const org = await session.kysely
      .selectFrom('orgs')
      .selectAll()
      .where('id', '=', entry.orgId)
      .executeTakeFirst();
    expect(org).toMatchObject({ id: entry.orgId, name: 'Acme' });
    const nodes = await session.kysely
      .selectFrom('nodes')
      .selectAll()
      .where('org_id', '=', entry.orgId)
      .execute();
    expect(nodes).toHaveLength(1);
    const seeded = await profiles.list(entry.orgId);
    expect(seeded).toHaveLength(1);
    expect(seeded[0]).toMatchObject({ id: 'local', nodeIds: [host.id] });
    expect(await profiles.getDefault(entry.orgId)).toBe('local');
    expect(nodes[0]).toMatchObject({
      org_id: entry.orgId,
      id: host.id,
      name: host.name,
      role: 'relay',
      status: 'online',
    });
    expect(store.get(entry.orgId)).toMatchObject({ name: 'Acme', role: 'relay' });
    const machine = JSON.parse(readFileSync(layout.machinePath(), 'utf8')) as {
      orgs: Array<{ orgId: string; name: string }>;
    };
    expect(machine.orgs).toContainEqual(
      expect.objectContaining({ orgId: entry.orgId, name: 'Acme' }),
    );

    await orgDb.bootstrap(entry.orgId, 'Renamed');
    await orgDb.bootstrap(entry.orgId, 'Renamed again');
    const stableOrg = await session.kysely
      .selectFrom('orgs')
      .selectAll()
      .where('id', '=', entry.orgId)
      .executeTakeFirst();
    expect(stableOrg?.name).toBe('Acme');
    expect(
      await session.kysely
        .selectFrom('nodes')
        .selectAll()
        .where('org_id', '=', entry.orgId)
        .execute(),
    ).toHaveLength(1);

    store.upsert({ ...entry, name: 'Stale' });
    await reconcileOrgRegistry({ machine: provider, machineConfig, store, logger });
    expect(store.get(entry.orgId)?.name).toBe('Acme');

    store.remove(entry.orgId);
    await reconcileOrgRegistry({ machine: provider, machineConfig, store, logger });
    expect(store.get(entry.orgId)).toMatchObject({ name: 'Acme', role: 'relay' });
    expect(store.getActive()).toBe(entry.orgId);

    const list = new ListOrgsUseCase(
      store,
      { listByOrg: async () => [] } as never,
      { count: async () => 0, findById: async () => null } as never,
    );
    const listed = await list.execute({ userId: uniqueId('user') });
    expect(listed.orgs.map((row) => row.orgId)).toContain(entry.orgId);

    const remove = new DeleteOrgUseCase(
      store,
      layout,
      { peerNodeIds: () => [], routeCommand: () => undefined } as never,
      orgDb,
      { listByOrg: async () => [], remove: async () => {}, listByUser: async () => [] } as never,
      { revokeUserFamilies: async () => {} } as never,
      { evict: () => undefined } as never,
      logger,
    );
    await remove.execute({
      orgId: entry.orgId,
      principal: {
        kind: 'user',
        userId: 'user-1',
        orgId: entry.orgId,
        capabilities: ['org.delete'],
        isHostAdmin: false,
      },
    });

    expect(
      await session.kysely
        .selectFrom('orgs')
        .selectAll()
        .where('id', '=', entry.orgId)
        .executeTakeFirst(),
    ).toBeUndefined();
    expect(
      await session.kysely
        .selectFrom('nodes')
        .selectAll()
        .where('org_id', '=', entry.orgId)
        .execute(),
    ).toEqual([]);
    expect(store.get(entry.orgId)).toBeUndefined();
    expect(existsSync(layout.orgDir(entry.orgId))).toBe(false);
    expect(existsSync(layout.orgDataDir(entry.orgId))).toBe(false);

    await reconcileOrgRegistry({ machine: provider, machineConfig, store, logger });
    expect(store.list()).toEqual([]);
    expect(store.getActive()).toBeNull();
  });

  test('keeps a registered org when the local node row is missing', async () => {
    const create = new CreateRelayOrgUseCase(
      store,
      orgDb,
      { execute: () => undefined } as never,
      { execute: () => undefined } as never,
      { execute: () => undefined } as never,
      profiles,
      machineConfig,
      { upsert: async () => undefined } as never,
      { load: async () => undefined } as never,
    );
    const entry = await create.execute({ name: 'Cutover', userId: uniqueId('user') });
    const host = machineConfig.get();
    const session = await provider.openOrg(entry.orgId);
    await session.kysely
      .deleteFrom('nodes')
      .where('org_id', '=', entry.orgId)
      .where('id', '=', host.id)
      .execute();

    await reconcileOrgRegistry({ machine: provider, machineConfig, store, logger });

    expect(store.get(entry.orgId)).toMatchObject({ orgId: entry.orgId, name: 'Cutover' });

    await orgDb.remove(entry.orgId);
    store.remove(entry.orgId);
  });
});
