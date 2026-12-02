import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { RotatedSessionInput } from '../../domain/identity/session-store.port.ts';
import {
  createIdentityDbFixture,
  type IdentityDbFixture,
  ORG_1,
  T0,
  T1,
  T2,
  T3,
  T4,
  T5,
  USER_A,
  USER_B,
} from './identity-sqlite.characterization.fixture.ts';
import { SessionStoreAdapter } from './session-repository.adapter.ts';

const F1 = 'family-1';
const F2 = 'family-2';
const F3 = 'family-3';

let fixture: IdentityDbFixture;
let sessions: SessionStoreAdapter;

beforeEach(() => {
  fixture = createIdentityDbFixture();
  sessions = new SessionStoreAdapter(fixture.provider);
});

afterEach(async () => {
  await fixture.dispose();
});

interface FamilySeed {
  id: string;
  fam: string;
  refresh: string;
  access: string;
  at: string;
  userId?: string;
}

async function createFamily(seed: FamilySeed): Promise<void> {
  await sessions.createFamily({
    id: seed.id,
    familyId: seed.fam,
    userId: seed.userId ?? USER_A,
    orgId: ORG_1,
    refreshHash: seed.refresh,
    accessHash: seed.access,
    createdAt: seed.at,
    lastUsedAt: seed.at,
    expiresAt: T5,
    absoluteExpiresAt: T5,
  });
}

function rotateNext(seed: FamilySeed): RotatedSessionInput {
  return {
    id: seed.id,
    familyId: seed.fam,
    userId: seed.userId ?? USER_A,
    orgId: ORG_1,
    refreshHash: seed.refresh,
    accessHash: seed.access,
    lastUsedAt: seed.at,
    expiresAt: T5,
    absoluteExpiresAt: T5,
  };
}

describe('session create and lookup', () => {
  test('createFamily roundtrips the exact session record through both hashes', async () => {
    await createFamily({
      id: 'session-1',
      fam: F1,
      refresh: 'refresh-1',
      access: 'access-1',
      at: T0,
    });

    const expected = {
      id: 'session-1',
      familyId: F1,
      userId: USER_A,
      orgId: ORG_1,
      refreshHash: 'refresh-1',
      accessHash: 'access-1',
      createdAt: T0,
      lastUsedAt: T0,
      expiresAt: T5,
      absoluteExpiresAt: T5,
      revokedAt: null,
      revokedReason: null,
    };
    expect(await sessions.findByRefreshHash('refresh-1')).toEqual(expected);
    expect(await sessions.findByAccessHash('access-1')).toEqual(expected);
    expect(await sessions.findByRefreshHash('missing')).toBeNull();
    expect(await sessions.findByAccessHash('missing')).toBeNull();
  });
});

describe('session rotation', () => {
  test('rotate replaces the row and records the old refresh as consumed', async () => {
    await createFamily({
      id: 'session-1',
      fam: F1,
      refresh: 'refresh-1',
      access: 'access-1',
      at: T0,
    });
    await sessions.rotate(
      rotateNext({ id: 'session-2', fam: F1, refresh: 'refresh-2', access: 'access-2', at: T1 }),
      'refresh-1',
    );

    expect(await sessions.findByRefreshHash('refresh-1')).toBeNull();
    expect(await sessions.findByAccessHash('access-1')).toBeNull();
    expect(await sessions.findByRefreshHash('refresh-2')).toEqual({
      id: 'session-2',
      familyId: F1,
      userId: USER_A,
      orgId: ORG_1,
      refreshHash: 'refresh-2',
      accessHash: 'access-2',
      createdAt: T1,
      lastUsedAt: T1,
      expiresAt: T5,
      absoluteExpiresAt: T5,
      revokedAt: null,
      revokedReason: null,
    });
    expect(await sessions.findConsumedRefresh('refresh-1')).toEqual({
      refreshHash: 'refresh-1',
      familyId: F1,
      consumedAt: T1,
    });
    expect(await sessions.findConsumedRefresh('refresh-2')).toBeNull();
  });

  test('rotate with an unknown refresh throws and writes nothing', async () => {
    await createFamily({
      id: 'session-1',
      fam: F1,
      refresh: 'refresh-1',
      access: 'access-1',
      at: T0,
    });

    await expect(
      sessions.rotate(
        rotateNext({ id: 'session-2', fam: F1, refresh: 'refresh-2', access: 'access-2', at: T1 }),
        'refresh-missing',
      ),
    ).rejects.toThrow();
    expect(await sessions.findByRefreshHash('refresh-2')).toBeNull();
    expect(await sessions.findByRefreshHash('refresh-1')).not.toBeNull();
    expect(await sessions.findConsumedRefresh('refresh-missing')).toBeNull();
  });

  test('consumeRefresh is idempotent and keeps the first consumption time', async () => {
    await sessions.consumeRefresh('refresh-1', F1, T0);
    expect(await sessions.findConsumedRefresh('refresh-1')).toEqual({
      refreshHash: 'refresh-1',
      familyId: F1,
      consumedAt: T0,
    });

    await sessions.consumeRefresh('refresh-1', F1, T2);
    expect(await sessions.findConsumedRefresh('refresh-1')).toEqual({
      refreshHash: 'refresh-1',
      familyId: F1,
      consumedAt: T0,
    });
    expect(await sessions.findConsumedRefresh('missing')).toBeNull();
  });
});

describe('session listing', () => {
  test('listActiveByUser orders by last use and omits revoked or foreign sessions', async () => {
    await createFamily({
      id: 'session-1',
      fam: F1,
      refresh: 'refresh-1',
      access: 'access-1',
      at: T1,
    });
    await createFamily({
      id: 'session-2',
      fam: F2,
      refresh: 'refresh-2',
      access: 'access-2',
      at: T3,
    });
    await createFamily({
      id: 'session-3',
      fam: F3,
      refresh: 'refresh-3',
      access: 'access-3',
      at: T2,
    });
    await createFamily({
      id: 'session-4',
      fam: 'family-4',
      refresh: 'refresh-4',
      access: 'access-4',
      at: T3,
      userId: USER_B,
    });
    await sessions.revokeFamily(F2, T4, 'logout');

    expect(await sessions.listActiveByUser(USER_A)).toEqual([
      {
        familyId: F3,
        userId: USER_A,
        createdAt: T2,
        lastUsedAt: T2,
        expiresAt: T5,
        absoluteExpiresAt: T5,
      },
      {
        familyId: F1,
        userId: USER_A,
        createdAt: T1,
        lastUsedAt: T1,
        expiresAt: T5,
        absoluteExpiresAt: T5,
      },
    ]);
    expect(await sessions.listActiveByUser(USER_B)).toEqual([
      {
        familyId: 'family-4',
        userId: USER_B,
        createdAt: T3,
        lastUsedAt: T3,
        expiresAt: T5,
        absoluteExpiresAt: T5,
      },
    ]);
    expect(await sessions.listActiveByUser('user-missing')).toEqual([]);
  });
});

describe('session revocation', () => {
  test('revokeFamily stamps only live rows of that family and keeps the first reason', async () => {
    await createFamily({
      id: 'session-1',
      fam: F1,
      refresh: 'refresh-1',
      access: 'access-1',
      at: T0,
    });
    await createFamily({
      id: 'session-2',
      fam: F2,
      refresh: 'refresh-2',
      access: 'access-2',
      at: T0,
    });

    await sessions.revokeFamily(F1, T3, 'reuse');
    expect((await sessions.findByRefreshHash('refresh-1'))?.revokedAt).toBe(T3);
    expect((await sessions.findByRefreshHash('refresh-1'))?.revokedReason).toBe('reuse');
    expect((await sessions.findByRefreshHash('refresh-2'))?.revokedAt).toBeNull();

    await sessions.revokeFamily(F1, T4, 'later');
    expect((await sessions.findByRefreshHash('refresh-1'))?.revokedAt).toBe(T3);
    expect((await sessions.findByRefreshHash('refresh-1'))?.revokedReason).toBe('reuse');
    expect(await sessions.listActiveByUser(USER_A)).toHaveLength(1);
  });

  test('revokeUserFamilies revokes every live session of one user', async () => {
    await createFamily({
      id: 'session-1',
      fam: F1,
      refresh: 'refresh-1',
      access: 'access-1',
      at: T0,
    });
    await createFamily({
      id: 'session-2',
      fam: F2,
      refresh: 'refresh-2',
      access: 'access-2',
      at: T0,
    });
    await createFamily({
      id: 'session-3',
      fam: F3,
      refresh: 'refresh-3',
      access: 'access-3',
      at: T0,
      userId: USER_B,
    });

    await sessions.revokeUserFamilies(USER_A, T3, 'password_changed');
    expect((await sessions.findByRefreshHash('refresh-1'))?.revokedReason).toBe('password_changed');
    expect((await sessions.findByRefreshHash('refresh-2'))?.revokedReason).toBe('password_changed');
    expect((await sessions.findByRefreshHash('refresh-3'))?.revokedAt).toBeNull();

    await sessions.revokeUserFamilies(USER_A, T4, 'again');
    expect((await sessions.findByRefreshHash('refresh-1'))?.revokedAt).toBe(T3);
    expect(await sessions.listActiveByUser(USER_A)).toEqual([]);
    expect(await sessions.listActiveByUser(USER_B)).toHaveLength(1);
  });

  test('revokeUserFamiliesExcept keeps the exempt family live', async () => {
    await createFamily({
      id: 'session-1',
      fam: F1,
      refresh: 'refresh-1',
      access: 'access-1',
      at: T0,
    });
    await createFamily({
      id: 'session-2',
      fam: F2,
      refresh: 'refresh-2',
      access: 'access-2',
      at: T0,
    });
    await createFamily({
      id: 'session-3',
      fam: F3,
      refresh: 'refresh-3',
      access: 'access-3',
      at: T0,
    });

    await sessions.revokeUserFamiliesExcept(USER_A, F2, T3, 'logout_others');
    expect((await sessions.findByRefreshHash('refresh-1'))?.revokedAt).toBe(T3);
    expect((await sessions.findByRefreshHash('refresh-2'))?.revokedAt).toBeNull();
    expect((await sessions.findByRefreshHash('refresh-3'))?.revokedAt).toBe(T3);

    await sessions.revokeUserFamiliesExcept(USER_A, F3, T4, 'again');
    expect((await sessions.findByRefreshHash('refresh-1'))?.revokedAt).toBe(T3);
    expect((await sessions.findByRefreshHash('refresh-2'))?.revokedAt).toBe(T4);
    expect((await sessions.findByRefreshHash('refresh-3'))?.revokedAt).toBe(T3);
    expect(await sessions.listActiveByUser(USER_A)).toEqual([]);
  });
});
