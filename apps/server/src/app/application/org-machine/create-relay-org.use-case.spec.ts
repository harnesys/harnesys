import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AppConfig } from '../../../config.schema.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { ExecutionProfileAdapter } from '../../infra/execution-profile/execution-profile.adapter.ts';
import { HostFsLayoutAdapter } from '../../infra/fs-layout/host-fs-layout.adapter.ts';
import { MachineConfigAdapter } from '../../infra/machine-json/machine-config.adapter.ts';
import { OrgMachineStoreAdapter } from '../../infra/machine-json/org-machine-store.adapter.ts';
import { NodeRepositoryAdapter } from '../../infra/org-sqlite/node-repository.adapter.ts';
import { openOrgSqlite } from '../../infra/org-sqlite/org-sqlite-session.ts';
import { OrgDbAdapter } from '../../infra/persistence/org-db.adapter.ts';
import { RecordingLogger } from '../../infra/persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../../infra/persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../../infra/persistence/transaction/org-transaction.store.ts';
import { OrgSettingsAdapter } from '../../infra/skills/org-settings.adapter.ts';
import { CreateRelayOrgUseCase } from './create-relay-org.use-case.ts';
import { DeleteOrgUseCase } from './delete-org.use-case.ts';

function testConfig(home: string): AppConfig {
  return {
    environment: 'test',
    server: { host: '127.0.0.1', port: 47474, api: { prefix: 'api', version: undefined } },
    app: { name: 'test', version: '0.0.0' },
    harnesys: { home, masterKey: '', publicUrl: '', previewSubdomainPrefix: 'preview' },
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

describe('CreateRelayOrgUseCase', () => {
  let home = '';

  afterEach(() => {
    unbindOrgTransactions();
    if (home) {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test('create writes the org and self node rows plus the machine cache; delete removes both', async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-create-org-'));
    const config = testConfig(home);
    const layout = new HostFsLayoutAdapter(config);
    const machineConfig = new MachineConfigAdapter(layout, config);
    const provider = new SqlitePersistenceProvider(layout);
    const transactions = new OrgTransactionStore(provider, new RecordingLogger());
    unbindOrgTransactions();
    bindOrgTransactions(transactions);
    const store = new OrgMachineStoreAdapter(layout);
    const orgDb = new OrgDbAdapter(
      layout,
      machineConfig,
      provider,
      transactions,
      new NodeRepositoryAdapter(layout, provider),
      new RecordingLogger(),
    );
    const profiles = new ExecutionProfileAdapter(provider, transactions);
    const orgSettings = new OrgSettingsAdapter(
      layout,
      provider,
      transactions,
      new RecordingLogger(),
    );
    const useCase = new CreateRelayOrgUseCase(
      store,
      orgDb,
      { execute: () => undefined } as never,
      { execute: () => undefined } as never,
      { execute: () => undefined } as never,
      profiles,
      machineConfig,
      { upsert: async () => undefined } as never,
      orgSettings,
    );

    const entry = await useCase.execute({ name: 'Acme', userId: 'user-1' });

    expect(store.get(entry.orgId)).toMatchObject({ name: 'Acme', role: 'relay' });
    expect(store.getActive()).toBe(entry.orgId);
    const handle = openOrgSqlite(layout, entry.orgId);
    const org = handle.sqlite.query('SELECT id, name FROM orgs').get() as {
      id: string;
      name: string;
    };
    expect(org).toEqual({ id: entry.orgId, name: 'Acme' });
    const node = handle.sqlite.query('SELECT id, name, role, status FROM nodes').get() as {
      id: string;
      name: string;
      role: string;
      status: string;
    };
    expect(node).toEqual({
      id: machineConfig.get().id,
      name: machineConfig.get().name,
      role: 'relay',
      status: 'online',
    });
    const seededProfiles = await profiles.list(entry.orgId);
    expect(seededProfiles).toHaveLength(1);
    expect(seededProfiles[0]?.id).toBe('local');
    expect(seededProfiles[0]?.nodeIds).toEqual([machineConfig.get().id]);
    expect(await profiles.getDefault(entry.orgId)).toBe('local');

    const remove = new DeleteOrgUseCase(
      store,
      layout,
      { peerNodeIds: () => [], routeCommand: () => undefined } as never,
      orgDb,
      { listByOrg: async () => [], remove: async () => {}, listByUser: async () => [] } as never,
      { revokeUserFamilies: async () => {} } as never,
      orgSettings,
      new RecordingLogger(),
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

    expect(store.get(entry.orgId)).toBeUndefined();
    expect(existsSync(layout.orgDir(entry.orgId))).toBe(false);
  });

  test('rolls back org db, filesystem dirs, machine store, path owners, and settings when a post-bootstrap step fails', async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-create-org-rollback-'));
    const config = testConfig(home);
    const layout = new HostFsLayoutAdapter(config);
    const machineConfig = new MachineConfigAdapter(layout, config);
    const provider = new SqlitePersistenceProvider(layout);
    const transactions = new OrgTransactionStore(provider, new RecordingLogger());
    unbindOrgTransactions();
    bindOrgTransactions(transactions);
    const store = new OrgMachineStoreAdapter(layout);
    const orgDb = new OrgDbAdapter(
      layout,
      machineConfig,
      provider,
      transactions,
      new NodeRepositoryAdapter(layout, provider),
      new RecordingLogger(),
    );
    const profiles = new ExecutionProfileAdapter(provider, transactions);
    const orgSettings = new OrgSettingsAdapter(
      layout,
      provider,
      transactions,
      new RecordingLogger(),
    );
    const releasedOrgs: string[] = [];
    const useCase = new CreateRelayOrgUseCase(
      store,
      orgDb,
      { execute: async () => undefined } as never,
      {
        execute: async () => {
          throw new Error('attach folder failed');
        },
      } as never,
      { execute: async () => undefined } as never,
      profiles,
      machineConfig,
      { upsert: async () => undefined } as never,
      orgSettings,
      layout,
      {
        releaseByOrg: async (orgId: string) => {
          releasedOrgs.push(orgId);
        },
      } as never,
    );

    await expect(
      useCase.execute({ name: 'Broken Org', userId: 'user-1', workspacePath: '/tmp/repo' }),
    ).rejects.toThrow('attach folder failed');

    expect(store.list()).toEqual([]);
    expect(releasedOrgs).toHaveLength(1);
    const rolledBackOrgId = releasedOrgs[0];
    expect(rolledBackOrgId).toBeDefined();
    expect(existsSync(layout.orgDir(rolledBackOrgId as string))).toBe(false);
  });
});
