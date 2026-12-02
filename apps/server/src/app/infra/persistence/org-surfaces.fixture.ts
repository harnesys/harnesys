import { afterAll, describe } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HostTransport, WidgetDoc } from '@harnesys/contracts';
import { WidgetDocSchema } from '@harnesys/contracts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { AccountRepositoryAdapter } from '../apps/account-repository.adapter.ts';
import { AppRepositoryAdapter } from '../apps/app-repository.adapter.ts';
import { BrowserLoginAttemptAdapter } from '../browser/browser-login-attempt.adapter.ts';
import { BrowserCredentialRepositoryAdapter } from '../browser/credential-repository.adapter.ts';
import { DashboardStoreAdapter } from '../dashboards/dashboard-store.adapter.ts';
import { HostConnectionRepositoryAdapter } from '../hosts/host-connection-repository.adapter.ts';
import { HostJobStoreAdapter } from '../hosts/host-job-store.adapter.ts';
import { createTestLayout } from '../issues/board-repository.test-layout.ts';
import { HookRunAdapter } from '../org-sqlite/hook-run.adapter.ts';
import { PluginRegistryAdapter } from '../plugins/plugin-registry.adapter.ts';
import type { PersistenceProvider } from './persistence-provider.ts';
import { PostgresPersistenceProvider } from './postgres/postgres-persistence-provider.ts';
import {
  DATABASE_URL,
  postgresConfig,
  RUN_POSTGRES,
  uniqueId,
} from './postgres/postgres-run-path.fixture.ts';
import { RecordingLogger } from './sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from './sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from './transaction/org-transaction.store.ts';

export const NOW = '2026-12-02T00:00:00.000Z';

class MemorySecrets extends SecretStorePort {
  private readonly values = new Map<string, string>();

  async get(orgId: string, key: string): Promise<string | null> {
    return this.values.get(`${orgId}|${key}`) ?? null;
  }

  async set(orgId: string, key: string, value: string): Promise<void> {
    this.values.set(`${orgId}|${key}`, value);
  }

  async delete(orgId: string, key: string): Promise<void> {
    this.values.delete(`${orgId}|${key}`);
  }

  async listKeys(orgId: string): Promise<string[]> {
    return [...this.values.keys()]
      .filter((key) => key.startsWith(`${orgId}|`))
      .map((key) => key.slice(orgId.length + 1));
  }
}

export interface SurfaceHarness {
  provider: PersistenceProvider;
  transactions: OrgTransactionStore;
  secrets: MemorySecrets;
  hosts: HostConnectionRepositoryAdapter;
  hostJobs: HostJobStoreAdapter;
  apps: AppRepositoryAdapter;
  accounts: AccountRepositoryAdapter;
  browserCredentials: BrowserCredentialRepositoryAdapter;
  browserAttempts: BrowserLoginAttemptAdapter;
  plugins: PluginRegistryAdapter;
  dashboards: DashboardStoreAdapter;
  hooks: HookRunAdapter;
  orgId(label: string): string;
  seedOrg(orgId: string): Promise<void>;
  close(): Promise<void>;
}

function adaptersFor(provider: PersistenceProvider, secrets: MemorySecrets): SurfaceHarness {
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  return {
    provider,
    transactions,
    secrets,
    hosts: new HostConnectionRepositoryAdapter(provider, new RecordingLogger()),
    hostJobs: new HostJobStoreAdapter(provider, transactions),
    apps: new AppRepositoryAdapter(provider),
    accounts: new AccountRepositoryAdapter(provider),
    browserCredentials: new BrowserCredentialRepositoryAdapter(provider, transactions, secrets),
    browserAttempts: new BrowserLoginAttemptAdapter(provider),
    plugins: new PluginRegistryAdapter(provider, transactions),
    dashboards: new DashboardStoreAdapter(provider, transactions, new RecordingLogger()),
    hooks: new HookRunAdapter(provider),
    orgId: (label) => `${provider.dialect}-${label}-${crypto.randomUUID()}`,
    seedOrg: async (orgId) => {
      if (provider.dialect !== 'postgres') {
        return;
      }
      const session = await provider.openOrg(orgId);
      await session.kysely
        .insertInto('orgs')
        .values({ id: orgId, name: orgId, created_at: NOW, updated_at: NOW })
        .execute();
    },
    close: async () => undefined,
  };
}

function sqliteHarness(): SurfaceHarness {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-surfaces-'));
  const harness = adaptersFor(
    new SqlitePersistenceProvider(createTestLayout(home)),
    new MemorySecrets(),
  );
  return { ...harness, close: async () => rmSync(home, { recursive: true, force: true }) };
}

function postgresHarness(): SurfaceHarness {
  const provider = new PostgresPersistenceProvider(postgresConfig(DATABASE_URL));
  const harness = adaptersFor(provider, new MemorySecrets());
  const orgIds: string[] = [];
  return {
    ...harness,
    orgId: (label) => {
      const id = uniqueId(`pg-${label}`);
      orgIds.push(id);
      return id;
    },
    close: async () => {
      const session = await provider.openOrg('cleanup');
      if (orgIds.length > 0) {
        await session.kysely.deleteFrom('orgs').where('id', 'in', orgIds).execute();
      }
      await provider.onModuleDestroy();
    },
  };
}

export function eachSurfaceDialect(register: (harness: SurfaceHarness) => void): void {
  describeSurfaceSuite('SQLite', sqliteHarness, register);
  if (RUN_POSTGRES) {
    describeSurfaceSuite('Postgres', postgresHarness, register);
  }
}

function describeSurfaceSuite(
  dialect: string,
  makeHarness: () => SurfaceHarness,
  register: (harness: SurfaceHarness) => void,
): void {
  describe(`org surfaces on ${dialect}`, () => {
    const harness = makeHarness();
    afterAll(async () => {
      await harness.close();
    });
    register(harness);
  });
}

export async function seedOrg(harness: SurfaceHarness, label: string): Promise<string> {
  const orgId = harness.orgId(label);
  await harness.seedOrg(orgId);
  return orgId;
}

export const HOST_TRANSPORT: HostTransport = {
  kind: 'ssh',
  host: 'example.test',
  port: 22,
  username: 'root',
  auth: { method: 'agent' },
  keepAliveSec: 15,
};

export function hostInput(id: string, name: string) {
  return {
    id,
    name,
    description: 'test host',
    transport: HOST_TRANSPORT,
    hostKeys: [
      {
        algorithm: 'ssh-ed25519',
        fingerprint: 'SHA256:abcdefghijklmnop',
        publicKey: 'ssh-ed25519 AAAA test',
      },
    ],
    nodeId: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

export function appRecord(id: string, orgId: string) {
  return {
    id,
    orgId,
    kind: 'github-app',
    label: 'GitHub',
    status: 'configured' as const,
    lastError: null,
    values: {},
    secretFields: [],
    metadata: {},
    verifiedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

export function accountRecord(id: string, orgId: string, appId: string) {
  return {
    id,
    orgId,
    appId,
    kind: 'github-installation',
    externalAccountId: 'ext-1',
    partition: '',
    label: 'Install',
    status: 'connected' as const,
    lastError: null,
    scopes: [],
    expiresAt: null,
    config: {},
    secretFields: [],
    metadata: {},
    verifiedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

export function pluginRecord(name: string, orgId: string, revision: string) {
  return {
    orgId,
    name,
    source: 'builtin',
    revision,
    path: `/tmp/${orgId}/${name}`,
    dataPath: `/tmp/${orgId}/${name}-data`,
    format: 'agent-plugins' as const,
    grants: {},
    options: {},
    installedAt: NOW,
    updatedAt: NOW,
  };
}

export function widgetDoc(): WidgetDoc {
  return WidgetDocSchema.parse({
    schemaVersion: 1,
    title: 'Widget',
    primitive: 'custom',
    items: [],
    state: {},
    sources: [],
    derived: {},
    config: {},
  });
}
