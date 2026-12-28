import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MachineOrgEntry } from '@harnesys/contracts';
import type { AppConfig } from '../../../config.schema.ts';
import type { MembershipRecord } from '../../domain/identity/membership-repository.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { HostFsLayoutAdapter } from '../../infra/fs-layout/host-fs-layout.adapter.ts';
import { RecordingLogger } from '../../infra/persistence/sqlite/persistence-session.fixture.ts';
import { DeleteOrgUseCase } from './delete-org.use-case.ts';

const ORG_ID = 'org-delete-cleanup';
const OWNER: Principal = {
  kind: 'user',
  userId: 'user-owner',
  orgId: ORG_ID,
  capabilities: ['org.delete', 'org.update', 'org.read'],
  isHostAdmin: false,
};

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

describe('DeleteOrgUseCase path owners, invites, and identity transaction', () => {
  let home = '';

  afterEach(() => {
    if (home) {
      rmSync(home, { recursive: true, force: true });
      home = '';
    }
  });

  test('releases source path owners, deletes pending invites, and runs identity cleanup in a transaction', async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-delete-org-cleanup-'));
    const layout = new HostFsLayoutAdapter(testConfig(home));
    const store = new MemoryStore({ orgId: ORG_ID, name: 'Org', description: '', role: 'relay' });
    const rows: MembershipRecord[] = [
      {
        userId: 'solo-user',
        orgId: ORG_ID,
        capabilities: ['org.delete'],
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    const removed: string[] = [];
    const revoked: string[] = [];
    const events: string[] = [];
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
      {
        listByOrg: async () => rows.filter((row) => row.orgId === ORG_ID),
        remove: async (userId: string, orgId: string) => {
          removed.push(userId);
          const idx = rows.findIndex((row) => row.userId === userId && row.orgId === orgId);
          if (idx !== -1) {
            rows.splice(idx, 1);
          }
        },
        listByUser: async (userId: string) => rows.filter((row) => row.userId === userId),
      } as never,
      {
        revokeUserFamilies: async (userId: string) => {
          revoked.push(userId);
        },
      } as never,
      { evict: () => undefined } as never,
      new RecordingLogger(),
      {
        releaseByOrg: async (orgId: string) => {
          events.push(`pathOwners.releaseByOrg:${orgId}`);
        },
      } as never,
      {
        removePendingByOrg: async (orgId: string) => {
          events.push(`invites.removePendingByOrg:${orgId}`);
          return 2;
        },
      } as never,
      {
        run: async <T>(work: () => Promise<T>) => {
          events.push('identityTx:start');
          try {
            return await work();
          } finally {
            events.push('identityTx:end');
          }
        },
      } as never,
    );

    await useCase.execute({ orgId: ORG_ID, principal: OWNER });

    expect(events).toEqual([
      `pathOwners.releaseByOrg:${ORG_ID}`,
      'identityTx:start',
      `invites.removePendingByOrg:${ORG_ID}`,
      'identityTx:end',
    ]);
    expect(removed).toEqual(['solo-user']);
    expect(revoked).toEqual(['solo-user']);
  });
});
