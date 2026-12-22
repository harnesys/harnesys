import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { EULA_CURRENT_AGREEMENT } from '@harnesys/contracts';
import { sql } from 'kysely';
import { Pool } from 'pg';
import { AcceptEulaUseCase } from '../../application/eula/accept-eula.use-case.ts';
import { GetEulaStatusUseCase } from '../../application/eula/get-eula-status.use-case.ts';
import {
  DEFAULT_PLUGIN_REGISTRY_SOURCE,
  EnsureDefaultPluginMarketplacesUseCase,
} from '../../application/plugins/ensure-default-plugin-marketplaces.use-case.ts';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { EulaAdapter } from '../eula/eula.adapter.ts';
import { PostgresPersistenceProvider } from '../persistence/postgres/postgres-persistence-provider.ts';
import {
  DATABASE_URL,
  postgresConfig,
  RUN_POSTGRES,
  uniqueId,
} from '../persistence/postgres/postgres-run-path.fixture.ts';
import { PluginMarketplacesAdapter } from '../plugins/plugin-marketplaces.adapter.ts';
import { PresetRepositoryAdapter } from '../presets/preset-repository.adapter.ts';

const describePostgres = RUN_POSTGRES ? describe : describe.skip;

const AGENT_BODY = {
  agent: {
    name: 'Coder',
    role: 'Engineer',
    instructions: 'write code',
    config: {},
    hooks: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    sources: [],
    secretNames: [],
    subagents: [],
  },
  skills: [],
  mcpServers: [],
};

function quoteIdent(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

function schemaUrl(base: string, schema: string): string {
  const url = new URL(base);
  url.searchParams.set('options', `-c search_path=${schema}`);
  return url.toString();
}

function layoutStub(): HostFsLayoutPort {
  return {
    marketplaceInstallPath: (registryId: string) => `/tmp/marketplaces/${registryId}`,
  } as HostFsLayoutPort;
}

describePostgres('machine store on Postgres', () => {
  const schema = `harnesys_machine_${crypto.randomUUID().replaceAll('-', '')}`;
  let admin: Pool;
  let provider: PostgresPersistenceProvider;

  beforeAll(async () => {
    admin = new Pool({ connectionString: DATABASE_URL });
    await admin.query(`CREATE SCHEMA ${quoteIdent(schema)}`);
    provider = new PostgresPersistenceProvider(postgresConfig(schemaUrl(DATABASE_URL, schema)));
  });

  afterAll(async () => {
    await provider?.onModuleDestroy();
    await admin?.query(`DROP SCHEMA IF EXISTS ${quoteIdent(schema)} CASCADE`);
    await admin?.end();
  });

  test('runs the machine migration once and creates five global tables', async () => {
    const session = await provider.openMachine();
    expect(session.dialect).toBe('postgres');
    const ledger = await sql<{ version: string }>`
      SELECT version FROM machine_schema_migrations ORDER BY version
    `.execute(session.kysely);
    expect(ledger.rows.map((row) => row.version)).toEqual([
      '0012_machine_global',
      '0013_source_path_owners',
    ]);

    const tables = await sql<{ table_name: string }>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = ${schema}
        AND table_name IN (
          'presets', 'eula_consents', 'plugin_registries', 'plugin_catalog_entries',
          'source_path_owners'
        )
      ORDER BY table_name
    `.execute(session.kysely);
    expect(tables.rows.map((row) => row.table_name)).toEqual([
      'eula_consents',
      'plugin_catalog_entries',
      'plugin_registries',
      'presets',
      'source_path_owners',
    ]);

    const indexes = await sql<{ indexname: string }>`
      SELECT indexname FROM pg_indexes
      WHERE schemaname = ${schema}
        AND indexname IN (
          'plugin_registries_name_unique',
          'plugin_catalog_entries_registry_plugin_unique'
        )
      ORDER BY indexname
    `.execute(session.kysely);
    expect(indexes.rows.map((row) => row.indexname)).toEqual([
      'plugin_catalog_entries_registry_plugin_unique',
      'plugin_registries_name_unique',
    ]);

    const scoped = await sql<{ table_name: string }>`
      SELECT table_name FROM information_schema.columns
      WHERE table_schema = ${schema} AND column_name = 'org_id'
        AND table_name IN (
          'presets', 'eula_consents', 'plugin_registries', 'plugin_catalog_entries'
        )
    `.execute(session.kysely);
    expect(scoped.rows).toEqual([]);

    const second = new PostgresPersistenceProvider(postgresConfig(schemaUrl(DATABASE_URL, schema)));
    try {
      await second.openMachine();
      const applied = await sql<{ version: string }>`
        SELECT version FROM machine_schema_migrations
      `.execute(session.kysely);
      expect(applied.rows).toHaveLength(2);
    } finally {
      await second.onModuleDestroy();
    }
  });

  test('presets roundtrip CRUD and list filters without org scope', async () => {
    const presets = new PresetRepositoryAdapter(provider);
    const id = uniqueId('machine-preset');
    const saved = await presets.save({
      id,
      kind: 'agent',
      origin: 'user',
      version: '1.0.0',
      name: 'Coder',
      description: 'global preset',
      tags: ['dev'],
      body: AGENT_BODY,
    });
    expect(saved.tags).toEqual(['dev']);
    expect(await presets.findById('agent', id)).toMatchObject({ description: 'global preset' });
    expect(await presets.findById('board', id)).toBeNull();
    expect((await presets.list({ kind: 'agent' })).map((item) => item.id)).toContain(id);
    expect((await presets.listDetailed({ origin: 'user' })).map((item) => item.id)).toContain(id);
    expect((await presets.get('agent', id))?.body).toEqual(AGENT_BODY);

    const updated = await presets.save({
      id,
      kind: 'agent',
      origin: 'user',
      version: '1.0.1',
      name: 'Coder 2',
      body: AGENT_BODY,
    });
    expect(updated.createdAt).toBe(saved.createdAt);
    expect(updated.name).toBe('Coder 2');

    const other = new PresetRepositoryAdapter(provider);
    expect((await other.findAnyById(id))?.name).toBe('Coder 2');

    await presets.delete('agent', id);
    expect(await presets.findAnyById(id)).toBeNull();
  });

  test('EULA status and accept share one consent row', async () => {
    const eula = new EulaAdapter(provider);
    const status = new GetEulaStatusUseCase(eula);
    expect((await status.execute()).consent).toBeNull();

    const accepted = await new AcceptEulaUseCase(eula).execute({
      agreementId: EULA_CURRENT_AGREEMENT.id,
    });
    expect(accepted.consent?.agreementId).toBe(EULA_CURRENT_AGREEMENT.id);
    const reread = await new GetEulaStatusUseCase(new EulaAdapter(provider)).execute();
    expect(reread.consent?.agreementId).toBe(EULA_CURRENT_AGREEMENT.id);

    const second = new Date(Date.parse(accepted.consent?.acceptedAt ?? '') + 1000).toISOString();
    await eula.recordConsent({ agreementId: EULA_CURRENT_AGREEMENT.id, acceptedAt: second });
    expect((await eula.getConsent(EULA_CURRENT_AGREEMENT.id))?.acceptedAt).toBe(second);
  });

  test('plugin registries, catalog replace, and rollback on a failed replace', async () => {
    const registries = new PluginMarketplacesAdapter(provider);
    const id = uniqueId('machine-marketplace');
    const now = new Date().toISOString();
    await registries.upsert({
      id,
      name: id,
      kind: 'claude-marketplace',
      source: `acme/${id}`,
      path: `/tmp/${id}`,
      createdAt: now,
      updatedAt: now,
    });
    expect((await registries.findById(id))?.source).toBe(`acme/${id}`);
    expect((await registries.findByName(id))?.id).toBe(id);
    expect((await registries.list()).map((row) => row.id)).toContain(id);

    await registries.replaceCatalog(id, [
      {
        registryId: id,
        pluginName: 'hello-world',
        displayName: 'Hello',
        installable: true,
        installSource: { type: 'relative', path: './plugins/hello' },
      },
      { registryId: id, pluginName: 'other-tool', installable: false },
    ]);
    expect((await registries.listCatalog({ registryId: id })).map((e) => e.pluginName)).toEqual([
      'hello-world',
      'other-tool',
    ]);
    expect((await registries.listCatalog({ q: 'HELLO' })).map((e) => e.pluginName)).toEqual([
      'hello-world',
    ]);
    expect((await registries.findCatalogEntry(id, 'hello-world'))?.displayName).toBe('Hello');

    await expect(
      registries.replaceCatalog(id, [
        { registryId: id, pluginName: 'duplicate', installable: true },
        { registryId: id, pluginName: 'duplicate', installable: false },
      ]),
    ).rejects.toThrow();
    expect((await registries.listCatalog({ registryId: id })).map((e) => e.pluginName)).toEqual([
      'hello-world',
      'other-tool',
    ]);

    const other = new PluginMarketplacesAdapter(provider);
    expect((await other.findById(id))?.id).toBe(id);

    await registries.delete(id);
    expect(await registries.findById(id)).toBeUndefined();
    expect(await registries.listCatalog({ registryId: id })).toEqual([]);
  });

  test('default marketplace seeding is lazy, global, and idempotent', async () => {
    const registries = new PluginMarketplacesAdapter(provider);
    const ensureDefault = new EnsureDefaultPluginMarketplacesUseCase(registries, layoutStub());
    await ensureDefault.execute();
    await ensureDefault.execute();
    const rows = await registries.list();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.source).toBe(DEFAULT_PLUGIN_REGISTRY_SOURCE);
    const other = new PluginMarketplacesAdapter(provider);
    expect(await other.findByName(rows[0]?.name ?? '')).toBeDefined();
  });
});
