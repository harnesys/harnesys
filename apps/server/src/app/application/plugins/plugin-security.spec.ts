import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ForbiddenException } from '@harnesys/brix';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { PluginValidationException } from '../../domain/plugin/plugin.error.ts';
import { PluginRegistriesPort } from '../../domain/plugin/plugin-registries.port.ts';
import { ensureOrgSchema } from '../../infra/org-sqlite/org-sql-ensure.ts';
import { RecordingLogger } from '../../infra/persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../../infra/persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../../infra/persistence/transaction/org-transaction.store.ts';
import { PluginRegistryAdapter } from '../../infra/plugins/plugin-registry.adapter.ts';
import { InstallPluginUseCase } from './install-plugin.use-case.ts';
import { InvalidatePluginsUseCase } from './invalidate-plugins.use-case.ts';
import { RemovePluginUseCase } from './remove-plugin.use-case.ts';
import { UpdatePluginUseCase } from './update-plugin.use-case.ts';

const hostAdminPrincipal: UserPrincipal = {
  kind: 'user',
  userId: 'u-host-admin',
  capabilities: ['org.update', 'host.promote'],
  orgId: 'org-1',
  isHostAdmin: true,
};

const orgAdminPrincipal: UserPrincipal = {
  kind: 'user',
  userId: 'u-org-admin',
  capabilities: ['org.update'],
  orgId: 'org-1',
  isHostAdmin: false,
};

describe('plugin install/update/remove security guards (CRIT-11)', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function setupHarness(prefix: string) {
    const home = mkdtempSync(join(tmpdir(), prefix));
    dirs.push(home);
    const orgId = 'org-1';
    const layout = createLayout(home);
    layout.ensureOrgDir(orgId);
    const provider = new SqlitePersistenceProvider(layout);
    const registry = new PluginRegistryAdapter(
      provider,
      new OrgTransactionStore(provider, new RecordingLogger()),
    );
    const invalidate = fakeInvalidate();
    return {
      home,
      orgId,
      layout,
      registry,
      install: new InstallPluginUseCase(registry, fakeRegistries(), layout, invalidate),
      update: new UpdatePluginUseCase(registry, layout, invalidate),
      remove: new RemovePluginUseCase(registry, layout, invalidate),
    };
  }

  test('non-host-admin attempting body.path local plugin install is rejected with 403 Forbidden', async () => {
    const { home, orgId, layout, install } = setupHarness('harnesys-plugins-403-');
    const fixture = writeFixture(join(home, 'fixture-plugin'), 'demo-plugin');

    await expect(
      install.execute({
        orgId,
        body: { path: fixture, pluginName: 'demo-plugin' },
        principal: orgAdminPrincipal,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    await expect(
      install.execute({
        orgId,
        body: { path: fixture, pluginName: 'demo-plugin' },
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(existsSync(join(layout.pluginsDir(orgId), 'demo-plugin'))).toBe(false);
  });

  test('non-host-admin cannot refresh a local path plugin via UpdatePluginUseCase', async () => {
    const { home, orgId, install, update } = setupHarness('harnesys-plugins-upd-');
    const fixture = writeFixture(join(home, 'fixture-plugin'), 'demo-plugin');

    await install.execute({
      orgId,
      body: { path: fixture, pluginName: 'demo-plugin' },
      principal: hostAdminPrincipal,
    });

    await expect(
      update.execute({
        orgId,
        name: 'demo-plugin',
        body: {},
        principal: orgAdminPrincipal,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  test('invalid plugin names in body.pluginName or plugin.json are rejected before cpSync', async () => {
    const { home, orgId, layout, install } = setupHarness('harnesys-plugins-names-');
    const fixture = writeFixture(join(home, 'fixture-plugin'), 'safe-name');

    for (const badName of [
      '../escape',
      'foo/bar',
      'foo\\bar',
      'a..b',
      'bad\0name',
      '.dotstart',
      '-dashstart',
      'a'.repeat(65),
    ]) {
      await expect(
        install.execute({
          orgId,
          body: { path: fixture, pluginName: badName },
          principal: hostAdminPrincipal,
        }),
      ).rejects.toBeInstanceOf(PluginValidationException);
    }
    expect(existsSync(join(layout.orgDir(orgId), 'escape'))).toBe(false);

    const evilFixture = writeFixture(join(home, 'evil-manifest-plugin'), '../pwned');
    await expect(
      install.execute({
        orgId,
        body: { path: evilFixture },
        principal: hostAdminPrincipal,
      }),
    ).rejects.toBeInstanceOf(PluginValidationException);
    expect(existsSync(join(layout.orgDir(orgId), 'pwned'))).toBe(false);
  });

  test('RemovePluginUseCase rejects invalid names and escaping stored paths before rmSync', async () => {
    const { home, orgId, layout, registry, remove } = setupHarness('harnesys-plugins-rm-');

    for (const badName of ['../escape', 'foo/bar', 'foo\\bar', 'a..b', 'bad\0name']) {
      await expect(remove.execute({ orgId, name: badName })).rejects.toBeInstanceOf(
        PluginValidationException,
      );
    }

    const victimDir = join(home, 'victim-dir');
    mkdirSync(victimDir, { recursive: true });
    writeFileSync(join(victimDir, 'important.txt'), 'keep', 'utf8');

    const now = new Date().toISOString();
    await registry.upsert({
      orgId,
      name: 'corrupted-path',
      source: 'https://example.com/plugin.git',
      revision: 'abc',
      path: victimDir,
      dataPath: join(layout.pluginsDataDir(orgId), 'corrupted-path'),
      format: 'claude-compat',
      grants: {},
      options: {},
      installedAt: now,
      updatedAt: now,
    });

    await expect(
      remove.execute({ orgId, name: 'corrupted-path', deleteData: true }),
    ).rejects.toBeInstanceOf(PluginValidationException);
    expect(existsSync(join(victimDir, 'important.txt'))).toBe(true);

    layout.ensurePluginsDir(orgId);
    const symlinkPath = join(layout.pluginsDir(orgId), 'symlink-escape');
    symlinkSync(victimDir, symlinkPath);
    await registry.upsert({
      orgId,
      name: 'symlink-escape',
      source: 'https://example.com/plugin.git',
      revision: 'abc',
      path: symlinkPath,
      dataPath: join(layout.pluginsDataDir(orgId), 'symlink-escape'),
      format: 'claude-compat',
      grants: {},
      options: {},
      installedAt: now,
      updatedAt: now,
    });
    await expect(remove.execute({ orgId, name: 'symlink-escape' })).rejects.toBeInstanceOf(
      PluginValidationException,
    );
    expect(existsSync(join(victimDir, 'important.txt'))).toBe(true);

    const validPluginDir = join(layout.pluginsDir(orgId), 'corrupted-data');
    mkdirSync(validPluginDir, { recursive: true });
    await registry.upsert({
      orgId,
      name: 'corrupted-data',
      source: 'https://example.com/plugin.git',
      revision: 'abc',
      path: validPluginDir,
      dataPath: victimDir,
      format: 'claude-compat',
      grants: {},
      options: {},
      installedAt: now,
      updatedAt: now,
    });
    await expect(
      remove.execute({ orgId, name: 'corrupted-data', deleteData: true }),
    ).rejects.toBeInstanceOf(PluginValidationException);
    expect(existsSync(join(victimDir, 'important.txt'))).toBe(true);
    expect(existsSync(validPluginDir)).toBe(true);
  });
});

function writeFixture(dir: string, name: string): string {
  mkdirSync(join(dir, '.claude-plugin'), { recursive: true });
  writeFileSync(
    join(dir, '.claude-plugin', 'plugin.json'),
    JSON.stringify({ name, version: '0.0.1' }),
    'utf8',
  );
  return dir;
}

function fakeRegistries(): PluginRegistriesPort {
  return Object.create(PluginRegistriesPort.prototype) as PluginRegistriesPort;
}

function fakeInvalidate(): InvalidatePluginsUseCase {
  const useCase = Object.create(InvalidatePluginsUseCase.prototype) as InvalidatePluginsUseCase;
  useCase.execute = () => Promise.resolve();
  return useCase;
}

function createLayout(home: string): HostFsLayoutPort {
  return {
    home: () => home,
    orgDir: (orgId: string) => join(home, 'orgs', orgId),
    orgDbPath: (orgId: string) => join(home, 'orgs', orgId, 'org.db'),
    pluginsDir: (orgId: string) => join(home, 'orgs', orgId, 'plugins'),
    pluginsDataDir: (orgId: string) => join(home, 'orgs', orgId, 'plugins-data'),
    ensureOrgDir: (orgId: string) => {
      const dir = join(home, 'orgs', orgId);
      mkdirSync(dir, { recursive: true });
      const sqlite = new Database(join(dir, 'org.db'), { create: true });
      ensureOrgSchema(
        (sql) => {
          sqlite.exec(sql);
        },
        (sql) => sqlite.query(sql).all() as { name: string }[],
      );
      sqlite.close();
    },
    ensurePluginsDir: (orgId: string) => {
      const dir = join(home, 'orgs', orgId, 'plugins');
      mkdirSync(dir, { recursive: true });
      return dir;
    },
  } as HostFsLayoutPort;
}
