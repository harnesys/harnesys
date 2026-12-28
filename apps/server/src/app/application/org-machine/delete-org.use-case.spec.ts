import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MachineOrgEntry } from '@harnesys/contracts';
import type { AppConfig } from '../../../config.schema.ts';
import type { MembershipRecord } from '../../domain/identity/membership-repository.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgDbPort } from '../../domain/org/org-db.port.ts';
import { HostFsLayoutAdapter } from '../../infra/fs-layout/host-fs-layout.adapter.ts';
import { NodeRepositoryAdapter } from '../../infra/org-sqlite/node-repository.adapter.ts';
import { openOrgSqlite } from '../../infra/org-sqlite/org-sqlite-session.ts';
import { OrgDbAdapter } from '../../infra/persistence/org-db.adapter.ts';
import { RecordingLogger } from '../../infra/persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../../infra/persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../../infra/persistence/transaction/org-transaction.store.ts';
import { DeleteOrgUseCase } from './delete-org.use-case.ts';

const ORG_ID = 'org-delete';
const OWNER: Principal = {
  kind: 'user',
  userId: 'user-owner',
  orgId: ORG_ID,
  capabilities: ['org.delete', 'org.update', 'org.read'],
  isHostAdmin: false,
};

function identityFakes(rows: MembershipRecord[] = []) {
  const removed: string[] = [];
  const revoked: string[] = [];
  return {
    removed,
    revoked,
    memberships: {
      listByOrg: async () => rows.filter((row) => row.orgId === ORG_ID),
      remove: async (userId: string, orgId: string) => {
        removed.push(userId);
        const index = rows.findIndex((row) => row.userId === userId && row.orgId === orgId);
        if (index !== -1) {
          rows.splice(index, 1);
        }
      },
      listByUser: async (userId: string) => rows.filter((row) => row.userId === userId),
    },
    sessions: {
      revokeUserFamilies: async (userId: string) => {
        revoked.push(userId);
      },
    },
  };
}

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

class MemoryStore extends OrgMachineStore {
  private readonly entries = new Map<string, MachineOrgEntry>();

  constructor(entry: MachineOrgEntry) {
    super();
    this.entries.set(entry.orgId, entry);
  }

  list(): MachineOrgEntry[] {
    return [...this.entries.values()];
  }

  upsert(entry: MachineOrgEntry): void {
    this.entries.set(entry.orgId, entry);
  }

  remove(orgId: string): void {
    this.entries.delete(orgId);
  }

  getActive(): string | null {
    return null;
  }

  setActive(): void {}

  get(orgId: string): MachineOrgEntry | undefined {
    return this.entries.get(orgId);
  }
}

class FailingTeardown extends OrgDbPort {
  async bootstrap(): Promise<void> {}
  async bootstrapForImport(): Promise<void> {}
  async rename(): Promise<void> {}
  async remove(): Promise<void> {}
  async exists(): Promise<boolean> {
    return false;
  }
  async snapshot(): Promise<void> {}
  async restore(): Promise<void> {}
  teardown<T>(): Promise<T> {
    return Promise.reject(new Error('teardown failed'));
  }
}

describe('DeleteOrgUseCase', () => {
  let home = '';

  afterEach(() => {
    if (home) {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test('closes the org database before removing the org directory', async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-delete-org-'));
    const layout = new HostFsLayoutAdapter(testConfig(home));
    const store = new MemoryStore({ orgId: ORG_ID, name: 'Org', description: '', role: 'worker' });
    const provider = new SqlitePersistenceProvider(layout);
    const transactions = new OrgTransactionStore(provider, new RecordingLogger());
    const orgDb = new OrgDbAdapter(
      layout,
      null as never,
      provider,
      transactions,
      new NodeRepositoryAdapter(layout, provider),
      new RecordingLogger(),
    );
    const identity = identityFakes();
    const useCase = new DeleteOrgUseCase(
      store,
      layout,
      null as never,
      orgDb,
      identity.memberships as never,
      identity.sessions as never,
      { evict: () => undefined } as never,
      new RecordingLogger(),
    );
    const opened = openOrgSqlite(layout, ORG_ID);

    await useCase.execute({ orgId: ORG_ID, principal: OWNER });

    expect(() => opened.sqlite.query('SELECT 1 AS value').get()).toThrow();
    expect(existsSync(layout.orgDir(ORG_ID))).toBe(false);
    expect(store.get(ORG_ID)).toBeUndefined();
  });

  test('refuses a principal without org.delete and keeps the org', async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-delete-org-'));
    const layout = new HostFsLayoutAdapter(testConfig(home));
    layout.ensureOrgDir(ORG_ID);
    const store = new MemoryStore({ orgId: ORG_ID, name: 'Org', description: '', role: 'relay' });
    const identity = identityFakes();
    const useCase = new DeleteOrgUseCase(
      store,
      layout,
      null as never,
      {
        remove: async () => expect.unreachable('org db touched'),
        teardown: async () => {},
      } as never,
      identity.memberships as never,
      identity.sessions as never,
      { evict: () => undefined } as never,
      new RecordingLogger(),
    );
    await expect(
      useCase.execute({
        orgId: ORG_ID,
        principal: {
          kind: 'user',
          userId: 'intruder',
          orgId: ORG_ID,
          capabilities: ['org.read'],
          isHostAdmin: false,
        },
      }),
    ).rejects.toThrow('org.delete capability is required');
    expect(store.get(ORG_ID)).toBeDefined();
    expect(identity.removed).toEqual([]);
  });

  test('sweeps memberships and revokes sessions of users left with no org', async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-delete-org-'));
    const layout = new HostFsLayoutAdapter(testConfig(home));
    const store = new MemoryStore({ orgId: ORG_ID, name: 'Org', description: '', role: 'relay' });
    const identity = identityFakes([
      {
        userId: 'solo-user',
        orgId: ORG_ID,
        capabilities: ['org.read'],
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        userId: 'multi-user',
        orgId: ORG_ID,
        capabilities: ['org.read'],
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        userId: 'multi-user',
        orgId: 'org-other',
        capabilities: ['org.read'],
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
    const useCase = new DeleteOrgUseCase(
      store,
      layout,
      { peerNodeIds: () => [], routeCommand: async () => {} } as never,
      {
        remove: async () => {},
        teardown: async (_orgId: string, fn: () => void) => {
          fn();
        },
      } as never,
      identity.memberships as never,
      identity.sessions as never,
      { evict: () => undefined } as never,
      new RecordingLogger(),
    );

    await useCase.execute({ orgId: ORG_ID, principal: OWNER });

    expect(identity.removed.sort()).toEqual(['multi-user', 'solo-user']);
    expect(identity.revoked).toEqual(['solo-user']);
  });

  test('lets a signed-in member leave a worker org without org.delete', async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-delete-org-'));
    const layout = new HostFsLayoutAdapter(testConfig(home));
    layout.ensureNodesDir();
    writeFileSync(layout.nodeIdentityPath(ORG_ID), '{}', { mode: 0o600 });
    const store = new MemoryStore({ orgId: ORG_ID, name: 'Org', description: '', role: 'worker' });
    const identity = identityFakes();
    const useCase = new DeleteOrgUseCase(
      store,
      layout,
      null as never,
      {
        remove: async () => {},
        teardown: async (_orgId: string, fn: () => void) => fn(),
      } as never,
      identity.memberships as never,
      identity.sessions as never,
      { evict: () => undefined } as never,
      new RecordingLogger(),
    );
    await useCase.execute({
      orgId: ORG_ID,
      principal: {
        kind: 'user',
        userId: 'member',
        orgId: ORG_ID,
        capabilities: ['org.read'],
        isHostAdmin: false,
      },
    });
    expect(store.get(ORG_ID)).toBeUndefined();
    expect(existsSync(layout.nodeIdentityPath(ORG_ID))).toBe(false);
  });

  test('keeps the org when teardown fails', async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-delete-org-'));
    const layout = new HostFsLayoutAdapter(testConfig(home));
    layout.ensureOrgDir(ORG_ID);
    const store = new MemoryStore({ orgId: ORG_ID, name: 'Org', description: '', role: 'worker' });
    const identity = identityFakes([
      { userId: 'u', orgId: ORG_ID, capabilities: [], updatedAt: '2026-01-01T00:00:00.000Z' },
    ]);
    const useCase = new DeleteOrgUseCase(
      store,
      layout,
      null as never,
      new FailingTeardown(),
      identity.memberships as never,
      identity.sessions as never,
      { evict: () => undefined } as never,
      new RecordingLogger(),
    );

    await expect(useCase.execute({ orgId: ORG_ID, principal: OWNER })).rejects.toThrow(
      'teardown failed',
    );

    expect(existsSync(layout.orgDir(ORG_ID))).toBe(true);
    expect(store.get(ORG_ID)).toBeDefined();
    expect(identity.removed).toEqual([]);
  });
});
