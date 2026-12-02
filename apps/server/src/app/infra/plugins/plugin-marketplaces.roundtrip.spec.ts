import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CatalogEntry } from 'harnesys/plugins-catalog';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { closeMachineSqlite } from '../machine-sqlite/machine-sqlite-session.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { isMarketplaceJsonUrl, slugFromSource } from './plugin-git.ts';
import { PluginMarketplacesAdapter } from './plugin-marketplaces.adapter.ts';

describe('PluginMarketplacesAdapter roundtrip', () => {
  let home = '';

  afterEach(async () => {
    if (home && existsSync(home)) {
      await closeMachineSqlite(createLayout(home));
      rmSync(home, { recursive: true, force: true });
    }
  });

  test('upsert registry, replace catalog, filter, delete', async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-marketplaces-'));
    const layout = createLayout(home);
    const store = new PluginMarketplacesAdapter(new SqlitePersistenceProvider(layout));
    const now = new Date().toISOString();

    const registry = await store.upsert({
      id: 'acme-marketplace',
      name: 'acme-marketplace',
      kind: 'claude-marketplace',
      source: 'acme/marketplace',
      path: layout.marketplaceInstallPath('acme-marketplace'),
      createdAt: now,
      updatedAt: now,
    });
    expect(registry.id).toBe('acme-marketplace');
    expect(await store.list()).toHaveLength(1);
    expect((await store.findById('acme-marketplace'))?.source).toBe('acme/marketplace');
    expect((await store.findByName('acme-marketplace'))?.id).toBe('acme-marketplace');

    const entries: CatalogEntry[] = [
      {
        registryId: 'acme-marketplace',
        pluginName: 'hello-world',
        displayName: 'Hello',
        description: 'Greets the user',
        installable: true,
        installSource: { type: 'relative', path: './plugins/hello' },
      },
      {
        registryId: 'acme-marketplace',
        pluginName: 'other-tool',
        installable: false,
        unsupportedReason: 'npm only',
      },
    ];
    await store.replaceCatalog('acme-marketplace', entries);

    expect(await store.listCatalog()).toHaveLength(2);
    expect((await store.listCatalog({ q: 'hello' })).map((e) => e.pluginName)).toEqual([
      'hello-world',
    ]);
    expect(await store.listCatalog({ registryId: 'acme-marketplace' })).toHaveLength(2);
    expect((await store.findCatalogEntry('acme-marketplace', 'hello-world'))?.displayName).toBe(
      'Hello',
    );

    await store.delete('acme-marketplace');
    expect(await store.list()).toHaveLength(0);
    expect(await store.listCatalog()).toHaveLength(0);
    expect(existsSync(layout.machineDbPath())).toBe(true);
  });
});

describe('plugin-git helpers', () => {
  test('slugFromSource and isMarketplaceJsonUrl', () => {
    expect(slugFromSource('anthropics/claude-plugins-official')).toBe(
      'anthropics-claude-plugins-official',
    );
    expect(slugFromSource('https://example.com/org/marketplace.json')).toBe('org-marketplace');
    expect(isMarketplaceJsonUrl('https://cdn.example/marketplace.json')).toBe(true);
    expect(isMarketplaceJsonUrl('anthropics/claude-plugins-official')).toBe(false);
  });
});

function createLayout(home: string): HostFsLayoutPort {
  return {
    home: () => home,
    configPath: () => join(home, 'config.json'),
    machinePath: () => join(home, 'machine.json'),
    machineDbPath: () => join(home, 'machine.db'),
    identityDbPath: () => join(home, 'identity.db'),
    marketplacesDir: () => join(home, 'marketplaces'),
    marketplaceInstallPath: (registryId) => join(home, 'marketplaces', registryId),
    orgDir: (orgId) => join(home, 'orgs', orgId),
    orgDbPath: (orgId) => join(home, 'orgs', orgId, 'org.db'),
    orgDataDir: (orgId) => join(home, 'data', 'orgs', orgId),
    orgWorkspacePath: (orgId) => join(home, 'data', 'orgs', orgId, 'workspace'),
    orgSourceDir: (orgId: string, sourceId: string) =>
      join(home, 'data', 'orgs', orgId, 'sources', sourceId),
    sourceWorktreesDir: (orgId: string, sourceId: string) =>
      join(home, 'data', 'orgs', orgId, 'sources', `${sourceId}.worktrees`),
    ensureSourceWorktreesDir: (orgId: string, sourceId: string) =>
      join(home, 'data', 'orgs', orgId, 'sources', `${sourceId}.worktrees`),
    skillsDir: (orgId) => join(home, 'orgs', orgId, 'skills'),
    systemSkillsDir: () => join(home, 'skills'),
    hostAgentSkillsDir: () => join(home, '.agents', 'skills'),
    orgSettingsPath: (orgId) => join(home, 'orgs', orgId, 'settings.json'),
    skillsStagingDir: (orgId) => join(home, 'data', 'orgs', orgId, 'skills-staging'),
    mcpConfigPath: (orgId: string) => join(home, 'orgs', orgId, 'mcp.json'),
    pluginsDir: (orgId: string) => join(home, 'orgs', orgId, 'plugins'),
    pluginsDataDir: (orgId: string) => join(home, 'orgs', orgId, 'plugins-data'),
    lspConfigPath: (orgId: string) => join(home, 'orgs', orgId, 'lsp.json'),
    threadDir: (orgId: string, threadId: string) => join(home, 'orgs', orgId, 'threads', threadId),
    nodesDir: () => join(home, 'nodes'),
    nodeIdentityPath: (orgId: string) => join(home, 'nodes', `${orgId}.json`),
    ensureHome: () => {
      mkdirSync(home, { recursive: true });
    },
    ensureMarketplacesDir: () => {
      const dir = join(home, 'marketplaces');
      mkdirSync(dir, { recursive: true });
      return dir;
    },
    ensureOrgDir: () => undefined,
    ensureOrgDataDir: () => undefined,
    ensureOrgWorkspace: (orgId) => join(home, 'data', 'orgs', orgId, 'workspace'),
    ensureOrgSourceDir: (orgId, sourceId) => join(home, 'data', 'orgs', orgId, 'sources', sourceId),
    ensureSkillsDir: (orgId) => join(home, 'orgs', orgId, 'skills'),
    ensurePluginsDir: (orgId) => join(home, 'orgs', orgId, 'plugins'),
    ensureThreadDir: (orgId, threadId) => join(home, 'orgs', orgId, 'threads', threadId),
    ensureNodesDir: () => undefined,
    runDir: () => join(home, 'run'),
    ensureRunDir: () => join(home, 'run'),
    removeOrgDir: () => undefined,
    removeOrgDataDir: () => undefined,
  } as HostFsLayoutPort;
}
