import { Database } from 'bun:sqlite';
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AppConfig, HarnesysPathsConfig } from '../../../config.schema.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { SecretLockedException } from '../../domain/secret/secret.error.ts';
import { ensureOrgSchema } from '../org-sqlite/org-sql-ensure.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { loadOrCreateMasterKey } from './master-key.ts';
import { SecretStoreAdapter } from './secret-store.adapter.ts';

let testOrgSeq = 0;

function testAppConfig(overrides: Partial<HarnesysPathsConfig> = {}): AppConfig {
  return {
    environment: 'test',
    server: { host: '127.0.0.1', port: 47474, api: { prefix: 'api', version: undefined } },
    app: { name: 'test', version: '0' },
    harnesys: {
      home: '',
      masterKey: '',
      publicUrl: '',
      previewSubdomainPrefix: 'preview',
      ...overrides,
    },
    githubApp: {
      appId: '',
      privateKey: '',
      clientId: '',
      clientSecret: '',
      webhookSecret: '',
      appSlug: '',
    },
  };
}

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
    orgSourcesDir: (orgId) => join(home, 'data', 'orgs', orgId, 'sources'),
    ensureOrgSourcesDir: (orgId) => join(home, 'data', 'orgs', orgId, 'sources'),
    orgWorkspaceSourcePath: (orgId) => join(home, 'data', 'orgs', orgId, 'sources', 'Workspace'),
    ensureOrgWorkspaceSource: (orgId) => join(home, 'data', 'orgs', orgId, 'sources', 'Workspace'),
    skillsDir: (orgId) => join(home, 'orgs', orgId, 'skills'),
    systemSkillsDir: () => join(home, 'skills'),
    hostAgentSkillsDir: () => join(home, '.agents', 'skills'),
    orgSettingsPath: (orgId) => join(home, 'orgs', orgId, 'settings.json'),
    skillsStagingDir: (orgId) => join(home, 'data', 'orgs', orgId, 'skills-staging'),
    mcpConfigPath: (orgId) => join(home, 'orgs', orgId, 'mcp.json'),
    pluginsDir: (orgId) => join(home, 'orgs', orgId, 'plugins'),
    pluginsDataDir: (orgId) => join(home, 'orgs', orgId, 'plugins-data'),
    lspConfigPath: (orgId) => join(home, 'orgs', orgId, 'lsp.json'),
    threadDir: (orgId, threadId) => join(home, 'orgs', orgId, 'threads', threadId),
    nodesDir: () => join(home, 'nodes'),
    nodeIdentityPath: (orgId) => join(home, 'nodes', `${orgId}.json`),
    ensureHome: () => undefined,
    ensureMarketplacesDir: () => join(home, 'marketplaces'),
    ensureOrgDir: (orgId) => {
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
    ensureOrgDataDir: () => undefined,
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

function nextOrgId(): string {
  testOrgSeq += 1;
  return `11111111-1111-4111-8111-${String(testOrgSeq).padStart(12, '0')}`;
}

function createStore(home: string): SecretStoreAdapter {
  const layout = createLayout(home);
  return new SecretStoreAdapter(layout, new SqlitePersistenceProvider(layout), testAppConfig());
}

describe('SecretStoreAdapter', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-secret-'));
  let orgId = '';

  afterAll(() => {
    rmSync(home, { recursive: true, force: true });
  });

  beforeEach(() => {
    loadOrCreateMasterKey(home);
    bindOrgTransactions(
      new OrgTransactionStore(
        new SqlitePersistenceProvider(createLayout(home)),
        new RecordingLogger(),
      ),
    );
    orgId = nextOrgId();
    createLayout(home).ensureOrgDir(orgId);
  });

  afterEach(() => {
    unbindOrgTransactions();
  });

  test('onModuleInit fails closed on corrupt master key', () => {
    const corruptHome = mkdtempSync(join(tmpdir(), 'harnesys-secret-corrupt-'));
    try {
      writeFileSync(join(corruptHome, 'master.key'), 'corrupt');
      const layout = createLayout(corruptHome);
      const store = new SecretStoreAdapter(
        layout,
        new SqlitePersistenceProvider(layout),
        testAppConfig(),
      );
      expect(() => store.onModuleInit()).toThrow(SecretLockedException);
    } finally {
      rmSync(corruptHome, { recursive: true, force: true });
    }
  });

  test('roundtrip set then get', async () => {
    const store = createStore(home);
    await store.set(orgId, 'cloud:google:tokens', '{"refresh":"abc"}');
    expect(await store.get(orgId, 'cloud:google:tokens')).toBe('{"refresh":"abc"}');
  });

  test('missing key returns null', async () => {
    const store = createStore(home);
    expect(await store.get(orgId, 'missing')).toBeNull();
  });

  test('wrong master key fails closed', async () => {
    const layout = createLayout(home);
    const provider = new SqlitePersistenceProvider(layout);
    const store = new SecretStoreAdapter(layout, provider, testAppConfig());
    await store.set(orgId, 'k', 'v');
    const otherHome = mkdtempSync(join(tmpdir(), 'harnesys-secret-other-'));
    try {
      loadOrCreateMasterKey(otherHome);
      const other = new SecretStoreAdapter(
        {
          ...layout,
          home: () => otherHome,
          ensureHome: () => undefined,
        } as HostFsLayoutPort,
        provider,
        testAppConfig(),
      );
      await expect(other.get(orgId, 'k')).rejects.toBeInstanceOf(SecretLockedException);
    } finally {
      rmSync(otherHome, { recursive: true, force: true });
    }
  });

  test('listKeys and delete', async () => {
    const store = createStore(home);
    await store.set(orgId, 'a', '1');
    await store.set(orgId, 'b', '2');
    const keys = await store.listKeys(orgId);
    expect(keys.sort()).toEqual(['a', 'b']);
    await store.delete(orgId, 'a');
    expect(await store.get(orgId, 'a')).toBeNull();
    expect(await store.listKeys(orgId)).toEqual(['b']);
  });

  test('same key in two orgs stays isolated', async () => {
    const otherOrgId = nextOrgId();
    const store = createStore(home);
    await store.set(orgId, 'shared', 'first');
    await store.set(otherOrgId, 'shared', 'second');
    expect(await store.get(orgId, 'shared')).toBe('first');
    expect(await store.get(otherOrgId, 'shared')).toBe('second');
    expect((await store.listKeys(orgId)).sort()).toEqual(['shared']);
    expect((await store.listKeys(otherOrgId)).sort()).toEqual(['shared']);
    await store.set(orgId, 'shared', 'updated');
    expect(await store.get(orgId, 'shared')).toBe('updated');
    expect(await store.get(otherOrgId, 'shared')).toBe('second');
    await store.delete(orgId, 'shared');
    expect(await store.get(orgId, 'shared')).toBeNull();
    expect(await store.get(otherOrgId, 'shared')).toBe('second');
    expect(await store.listKeys(orgId)).toEqual([]);
    expect(await store.listKeys(otherOrgId)).toEqual(['shared']);
  });
});
