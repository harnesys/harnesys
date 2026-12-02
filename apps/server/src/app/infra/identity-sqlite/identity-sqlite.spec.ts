import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import {
  createIdentityDbFixture,
  type IdentityDbFixture,
} from './identity-sqlite.characterization.fixture.ts';
import { SessionStoreAdapter } from './session-repository.adapter.ts';
import { UserRepositoryAdapter } from './user-repository.adapter.ts';

let fixture: IdentityDbFixture;

describe('identity sqlite adapters', () => {
  beforeEach(() => {
    fixture = createIdentityDbFixture();
  });

  afterEach(async () => {
    await fixture.dispose();
  });

  test('user insert, findByLogin and count roundtrip', async () => {
    const repository = new UserRepositoryAdapter(fixture.provider);
    const createdAt = new Date().toISOString();
    await repository.insert({
      id: randomUUID(),
      login: 'ann',
      name: 'Ann',
      passwordHash: 'hash-1',
      createdAt,
    });
    const found = await repository.findByLogin('ann');
    expect(found?.name).toBe('Ann');
    expect(await repository.count()).toBe(1);
    expect(await repository.findByLogin('missing')).toBeNull();
  });

  test('session rotate consumes old refresh hash and revokeFamily silences', async () => {
    const store = new SessionStoreAdapter(fixture.provider);
    const now = new Date().toISOString();
    await store.createFamily({
      id: 's1',
      familyId: 'f1',
      userId: 'u1',
      orgId: 'org-1',
      refreshHash: 'r1',
      accessHash: 'a1',
      createdAt: now,
      lastUsedAt: now,
      expiresAt: now,
      absoluteExpiresAt: now,
    });
    await store.rotate(
      {
        id: 's2',
        familyId: 'f1',
        userId: 'u1',
        orgId: 'org-1',
        refreshHash: 'r2',
        accessHash: 'a2',
        lastUsedAt: now,
        expiresAt: now,
        absoluteExpiresAt: now,
      },
      'r1',
    );
    expect((await store.findByRefreshHash('r2'))?.id).toBe('s2');
    expect((await store.findConsumedRefresh('r1'))?.familyId).toBe('f1');
    expect(await store.findByRefreshHash('r1')).toBeNull();
    await store.revokeFamily('f1', now, 'reuse');
    expect((await store.findByRefreshHash('r2'))?.revokedReason).toBe('reuse');
  });
});
