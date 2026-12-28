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
  userRecord,
} from './promote-relay.fixtures.ts';
import { captureFetch, promotionHarness } from './promote-relay.use-case.spec.ts';
import { PromoteRelayUseCase } from './promote-relay.use-case.ts';

function createSliceUseCase() {
  const users = new FakeUsers();
  const memberships = new FakeMemberships();
  const sessions = new FakeIdentitySessions();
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
  return { users, memberships, sessions, useCase };
}

describe('PromoteRelayUseCase CRIT-01 hardening', () => {
  test('importIdentitySlice rejects foreign orgId memberships before writing anything', async () => {
    const { users, memberships, useCase } = createSliceUseCase();

    await expect(
      useCase.importIdentitySlice('org-1', {
        users: [userRecord('u1', '2026-10-12T00:00:00.000Z')],
        memberships: [
          {
            userId: 'u1',
            orgId: 'org-1',
            capabilities: ['org.read'],
            updatedAt: '2026-10-12T00:00:00.000Z',
          },
          {
            userId: 'u1',
            orgId: 'org-other',
            capabilities: ['org.delete'],
            updatedAt: '2026-10-12T00:00:00.000Z',
          },
        ],
      }),
    ).rejects.toMatchObject({ errorCode: 'VALIDATION_ERROR' });
    expect(users.rows).toHaveLength(0);
    expect(memberships.rows).toHaveLength(0);
  });

  test('importIdentitySlice preserves existing owner passwordHash and isHostAdmin and never grants host admin to new users', async () => {
    const { users, useCase } = createSliceUseCase();
    users.rows.push(userRecord('u-owner', '2026-10-10T00:00:00.000Z', true));

    await useCase.importIdentitySlice('org-1', {
      users: [
        {
          ...userRecord('u-owner', '2026-10-20T00:00:00.000Z', false),
          name: 'Updated Name',
          passwordHash: 'attacker-hash',
        },
        {
          ...userRecord('u-new', '2026-10-20T00:00:00.000Z', true),
          passwordHash: 'new-user-hash',
        },
      ],
      memberships: [
        {
          userId: 'u-owner',
          orgId: 'org-1',
          capabilities: ['org.read'],
          updatedAt: '2026-10-20T00:00:00.000Z',
        },
        {
          userId: 'u-new',
          orgId: 'org-1',
          capabilities: ['org.read'],
          updatedAt: '2026-10-20T00:00:00.000Z',
        },
      ],
    });

    const owner = await users.findById('u-owner');
    expect(owner?.passwordHash).toBe('hash-u-owner');
    expect(owner?.isHostAdmin).toBe(true);
    expect(owner?.name).toBe('Updated Name');
    const newcomer = await users.findById('u-new');
    expect(newcomer?.passwordHash).toBe('new-user-hash');
    expect(newcomer?.isHostAdmin).toBe(false);
  });

  test('accept rejects sourceRelayUrl that does not match persisted node identity', async () => {
    const harness = promotionHarness('sqlite');
    const network = await captureFetch(() => new Response('{}', { status: 200 }));
    try {
      await expect(
        harness.useCase.accept({
          orgId: 'org-1',
          sourceRelayUrl: 'https://evil-relay.example',
          promoteToken: 'promote-token',
        }),
      ).rejects.toMatchObject({ errorCode: 'VALIDATION_ERROR' });
      expect(network.urls).toEqual([]);
    } finally {
      network.restore();
    }
  });

  test('accept allows trailing-slash and case-normalized match for persisted relayUrl', async () => {
    const harness = promotionHarness('postgres');
    const network = await captureFetch(() => new Response('{}', { status: 200 }));
    try {
      const result = await harness.useCase.accept({
        orgId: 'org-1',
        sourceRelayUrl: 'HTTPS://OLD-RELAY:443/',
        promoteToken: 'promote-token',
      });
      expect(result).toEqual({ ok: true, orgId: 'org-1', role: 'relay' });
    } finally {
      network.restore();
    }
  });
});
