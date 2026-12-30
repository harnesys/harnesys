import { describe, expect, test } from 'bun:test';
import {
  FakeBackupSelection,
  FakeDataPack,
  FakeIdentities,
  FakeIdentitySessions,
  FakeMachineConfig,
  FakeMemberships,
  FakeNodes,
  FakeOrgDb,
  FakePromoteSessions,
  FakeSources,
  FakeStorage,
  FakeStore,
  FakeTicketKeys,
  FakeTransactions,
  FakeUsers,
  sessionRecord,
  userRecord,
} from './promote-relay.fixtures.ts';
import { PromoteRelayUseCase, shouldImportDataArchive } from './promote-relay.use-case.ts';

describe('shouldImportDataArchive', () => {
  test('only 200 imports the archive, 404 and 500 skip it', () => {
    expect(shouldImportDataArchive(200)).toBe(true);
    expect(shouldImportDataArchive(404)).toBe(false);
    expect(shouldImportDataArchive(500)).toBe(false);
  });
});

describe('PromoteRelayUseCase identity slice', () => {
  test('export keeps org memberships + referenced users, import upserts and revokes their sessions', async () => {
    const users = new FakeUsers();
    users.rows.push(userRecord('u1', '2026-10-10T00:00:00.000Z'));
    users.rows.push(userRecord('u2', '2026-10-11T00:00:00.000Z'));
    users.rows.push(userRecord('u3', '2026-10-12T00:00:00.000Z'));
    const memberships = new FakeMemberships();
    memberships.rows.push({
      userId: 'u1',
      orgId: 'org-1',
      capabilities: ['desk.write'],
      updatedAt: '2026-10-10T00:00:00.000Z',
    });
    memberships.rows.push({
      userId: 'u2',
      orgId: 'org-1',
      capabilities: [],
      updatedAt: '2026-10-11T00:00:00.000Z',
    });
    memberships.rows.push({
      userId: 'u3',
      orgId: 'org-2',
      capabilities: ['fleet.read'],
      updatedAt: '2026-10-12T00:00:00.000Z',
    });
    const sessions = new FakeIdentitySessions();
    sessions.rows.push(sessionRecord('s-1', 'family-1', 'u1'));
    sessions.rows.push(sessionRecord('s-2', 'family-2', 'u3'));
    const useCase = new PromoteRelayUseCase(
      new FakePromoteSessions(),
      new FakeNodes(),
      new FakeIdentities(),
      new FakeStore(),
      new FakeMachineConfig(),
      new FakeDataPack(),
      users,
      memberships,
      sessions,
      new FakeTicketKeys(),
      new FakeOrgDb(),
      new FakeStorage(),
      new FakeTransactions(),
      new FakeSources(),
      new FakeBackupSelection(),
    );

    const slice = await useCase.exportIdentitySlice('org-1');
    expect(slice.memberships).toEqual([
      {
        userId: 'u1',
        orgId: 'org-1',
        capabilities: ['desk.write'],
        updatedAt: '2026-10-10T00:00:00.000Z',
      },
      { userId: 'u2', orgId: 'org-1', capabilities: [], updatedAt: '2026-10-11T00:00:00.000Z' },
    ]);
    expect(slice.users.map((user) => user.id)).toEqual(['u1', 'u2']);

    await useCase.importIdentitySlice('org-1', slice);
    expect((await users.findById('u1'))?.id).toBe('u1');
    expect(sessions.rows.find((row) => row.id === 's-1')?.revokedReason).toBe('promote');
    expect(sessions.rows.find((row) => row.id === 's-1')?.revokedAt).not.toBeNull();
    expect(sessions.rows.find((row) => row.id === 's-1')?.revokedAt).not.toBeUndefined();
    expect(sessions.rows.find((row) => row.id === 's-2')?.revokedAt).toBeNull();
    expect(sessions.rows.find((row) => row.id === 's-2')?.revokedReason).toBeNull();
  });
});

describe('PromoteRelayUseCase storage paths', () => {
  test('postgres promotion transfers node data only and never requests org.db bytes', async () => {
    const harness = promotionHarness('postgres');
    const network = await captureFetch((url) => {
      if (url.endsWith('/org.db') || url.endsWith('/identity-slice')) {
        throw new Error(`unexpected transfer: ${url}`);
      }
      if (url.endsWith('/org-data.tgz')) {
        return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    });
    try {
      const result = await harness.useCase.accept({
        orgId: 'org-1',
        sourceRelayUrl: 'https://old-relay',
        promoteToken: 'promote-token',
      });
      expect(result).toEqual({ ok: true, orgId: 'org-1', role: 'relay' });
      expect(network.urls.some((url) => url.endsWith('/org.db'))).toBe(false);
      expect(network.urls.some((url) => url.endsWith('/identity-slice'))).toBe(false);
      expect(network.urls.some((url) => url.endsWith('/org-data.tgz'))).toBe(true);
      expect(network.urls.some((url) => url.endsWith('/promote/complete'))).toBe(true);
      expect(network.completeBody()).toEqual({
        promoteToken: 'promote-token',
        ticketKey: 'rotated:org-1',
      });
      expect(harness.nodes.importedDbBytes).toEqual([]);
      expect(harness.dataPack.unpacked).toEqual(['org-1']);
      expect(harness.identities.removed).toEqual(['org-1']);
      expect(harness.store.entry?.role).toBe('relay');
      expect(harness.store.entry?.relayUrl).toBeNull();
    } finally {
      network.restore();
    }
  });

  test('postgres promotion refuses when the shared database does not show this node as relay', async () => {
    const harness = promotionHarness('postgres');
    const target = harness.nodes.rows[0];
    if (target) {
      target.role = 'worker';
    }
    const network = await captureFetch(() => new Response('{}', { status: 200 }));
    try {
      await expect(
        harness.useCase.accept({
          orgId: 'org-1',
          sourceRelayUrl: 'https://old-relay',
          promoteToken: 'promote-token',
        }),
      ).rejects.toMatchObject({ errorCode: 'UNAUTHORIZED' });
      expect(network.urls).toEqual([]);
    } finally {
      network.restore();
    }
  });

  test('sqlite promotion still transfers org.db bytes and the identity slice', async () => {
    const harness = promotionHarness('sqlite');
    const network = await captureFetch((url) => {
      if (url.endsWith('/org.db')) {
        return new Response(new Uint8Array([7, 8, 9]), { status: 200 });
      }
      if (url.endsWith('/identity-slice')) {
        return new Response(JSON.stringify({ users: [], memberships: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/promote/complete')) {
        return new Response('{}', { status: 200 });
      }
      return new Response(null, { status: 404 });
    });
    try {
      await harness.useCase.accept({
        orgId: 'org-1',
        sourceRelayUrl: 'https://old-relay',
        promoteToken: 'promote-token',
      });
      expect(network.urls.some((url) => url.endsWith('/org.db'))).toBe(true);
      expect(network.urls.some((url) => url.endsWith('/identity-slice'))).toBe(true);
      expect(harness.nodes.importedDbBytes).toHaveLength(1);
      expect(Array.from(harness.nodes.importedDbBytes[0] ?? [])).toEqual([7, 8, 9]);
    } finally {
      network.restore();
    }
  });
});

export interface PromotionHarness {
  nodes: FakeNodes;
  store: FakeStore;
  identities: FakeIdentities;
  dataPack: FakeDataPack;
  orgDb: FakeOrgDb;
  sessions: FakePromoteSessions;
  useCase: PromoteRelayUseCase;
}

export function promotionHarness(mode: 'sqlite' | 'postgres'): PromotionHarness {
  const nodes = new FakeNodes();
  nodes.rows.push({
    id: 'relay-node',
    name: 'relay-node',
    role: 'relay',
    tokenHash: null,
    lastSeenAt: null,
    status: 'online',
    enrolledAt: '2026-12-02T00:00:00.000Z',
    diskFreeBytes: null,
    diskTotalBytes: null,
    dockerAvailable: null,
    osSandboxAvailable: null,
  });
  const store = new FakeStore();
  store.entry = {
    orgId: 'org-1',
    name: 'Org One',
    description: '',
    role: 'worker',
    relayUrl: 'https://old-relay',
  };
  const identities = new FakeIdentities();
  identities.write({
    orgId: 'org-1',
    nodeId: 'relay-node',
    nodeName: 'relay-node',
    role: 'worker',
    relayUrl: 'https://old-relay',
    token: 'worker-token',
    ticketKey: 'ticket-key',
  });
  const dataPack = new FakeDataPack();
  const orgDb = new FakeOrgDb();
  const sessions = new FakePromoteSessions();
  const useCase = new PromoteRelayUseCase(
    sessions,
    nodes,
    identities,
    store,
    new FakeMachineConfig('relay-node'),
    dataPack,
    new FakeUsers(),
    new FakeMemberships(),
    new FakeIdentitySessions(),
    new FakeTicketKeys(),
    orgDb,
    new FakeStorage(mode),
    new FakeTransactions(),
    new FakeSources(),
    new FakeBackupSelection(),
  );
  return { nodes, store, identities, dataPack, orgDb, sessions, useCase };
}

export async function captureFetch(handler: (url: string) => Response): Promise<{
  urls: string[];
  completeBody: () => unknown;
  restore: () => void;
}> {
  const original = globalThis.fetch;
  const urls: string[] = [];
  let completeBody: unknown = null;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    urls.push(url);
    if (url.endsWith('/promote/complete')) {
      completeBody = JSON.parse(String(init?.body ?? '{}')) as unknown;
    }
    return handler(url);
  }) as typeof fetch;
  return {
    urls,
    completeBody: () => completeBody,
    restore: () => {
      globalThis.fetch = original;
    },
  };
}
