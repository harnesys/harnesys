import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { IdentityAuditAdapter } from './identity-audit.adapter.ts';
import {
  createIdentityDbFixture,
  type IdentityDbFixture,
  ORG_1,
  ORG_2,
  seedUser,
  sortByUserAndOrg,
  T0,
  T1,
  T2,
  T3,
  USER_A,
  USER_B,
} from './identity-sqlite.characterization.fixture.ts';
import { MembershipRepositoryAdapter } from './membership-repository.adapter.ts';
import { LoginAttemptStoreAdapter, UserRepositoryAdapter } from './user-repository.adapter.ts';

let fixture: IdentityDbFixture;

beforeEach(() => {
  fixture = createIdentityDbFixture();
});

afterEach(async () => {
  await fixture.dispose();
});

describe('users', () => {
  test('insert roundtrips exact fields with null profile defaults', async () => {
    const users = new UserRepositoryAdapter(fixture.provider);
    await users.insert({
      id: USER_A,
      login: 'ann',
      name: 'Ann',
      passwordHash: 'hash-ann',
      createdAt: T0,
    });

    const expected = {
      id: USER_A,
      login: 'ann',
      name: 'Ann',
      avatar: null,
      color: null,
      passwordHash: 'hash-ann',
      isHostAdmin: false,
      createdAt: T0,
      updatedAt: T0,
    };
    expect(await users.findByLogin('ann')).toEqual(expected);
    expect(await users.findById(USER_A)).toEqual(expected);
    expect(await users.findByLogin('Ann')).toBeNull();
    expect(await users.findByLogin('missing')).toBeNull();
    expect(await users.findById('missing')).toBeNull();
  });

  test('updatePasswordHash and updateProfile touch only their columns', async () => {
    const users = new UserRepositoryAdapter(fixture.provider);
    await users.insert({
      id: USER_A,
      login: 'ann',
      name: 'Ann',
      passwordHash: 'hash-ann',
      createdAt: T0,
    });

    await users.updatePasswordHash(USER_A, 'hash-2', T1);
    expect(await users.findById(USER_A)).toEqual({
      id: USER_A,
      login: 'ann',
      name: 'Ann',
      avatar: null,
      color: null,
      passwordHash: 'hash-2',
      isHostAdmin: false,
      createdAt: T0,
      updatedAt: T1,
    });

    await users.updateProfile({
      id: USER_A,
      name: 'Ann B',
      avatar: 'https://example.test/avatar.png',
      color: 'blue',
      updatedAt: T2,
    });
    expect(await users.findById(USER_A)).toEqual({
      id: USER_A,
      login: 'ann',
      name: 'Ann B',
      avatar: 'https://example.test/avatar.png',
      color: 'blue',
      passwordHash: 'hash-2',
      isHostAdmin: false,
      createdAt: T0,
      updatedAt: T2,
    });

    await users.updateProfile({
      id: USER_A,
      name: 'Ann C',
      avatar: null,
      color: null,
      updatedAt: T3,
    });
    expect((await users.findById(USER_A))?.avatar).toBeNull();
    expect((await users.findById(USER_A))?.color).toBeNull();
    expect((await users.findById(USER_A))?.name).toBe('Ann C');
    expect((await users.findById(USER_A))?.updatedAt).toBe(T3);
  });

  test('count reflects rows and duplicate login is rejected', async () => {
    const users = new UserRepositoryAdapter(fixture.provider);
    expect(await users.count()).toBe(0);
    await users.insert({ id: USER_A, login: 'ann', name: 'Ann', passwordHash: 'h', createdAt: T0 });
    await users.insert({ id: USER_B, login: 'bob', name: 'Bob', passwordHash: 'h', createdAt: T0 });
    expect(await users.count()).toBe(2);

    await expect(
      users.insert({ id: 'other', login: 'ann', name: 'Ann 2', passwordHash: 'h', createdAt: T1 }),
    ).rejects.toThrow();
    expect(await users.count()).toBe(2);
    expect((await users.findByLogin('ann'))?.id).toBe(USER_A);
    expect(await users.findById('other')).toBeNull();
  });

  test('upsertSync inserts, updates only newer rows, and preserves credentials and host-admin flag', async () => {
    const users = new UserRepositoryAdapter(fixture.provider);
    const synced = {
      id: USER_A,
      login: 'ann',
      name: 'Ann',
      avatar: 'https://example.test/a.png',
      color: 'green' as const,
      passwordHash: 'hash-1',
      isHostAdmin: false,
      createdAt: T0,
      updatedAt: T1,
    };

    await users.upsertSync({ ...synced, isHostAdmin: true });
    expect(await users.findById(USER_A)).toEqual(synced);
    await users.upsertSync({ ...synced, name: 'Stale', updatedAt: T0 });
    expect(await users.findById(USER_A)).toEqual(synced);
    await users.upsertSync({ ...synced, name: 'Equal', updatedAt: T1 });
    expect(await users.findById(USER_A)).toEqual(synced);
    await users.upsertSync({
      ...synced,
      name: 'Newer',
      passwordHash: 'overwritten-hash',
      isHostAdmin: true,
      updatedAt: T2,
    });
    expect(await users.findById(USER_A)).toEqual({ ...synced, name: 'Newer', updatedAt: T2 });
  });
});

describe('memberships', () => {
  test('upsert stores capabilities and replaces the composite row', async () => {
    await seedUser(fixture.provider, USER_A);
    const memberships = new MembershipRepositoryAdapter(fixture.provider);

    await memberships.upsert({
      userId: USER_A,
      orgId: ORG_1,
      capabilities: ['desk.read', 'member.invite'],
      updatedAt: T0,
    });
    expect(await memberships.findByUserAndOrg(USER_A, ORG_1)).toEqual({
      userId: USER_A,
      orgId: ORG_1,
      capabilities: ['desk.read', 'member.invite'],
      updatedAt: T0,
    });

    await memberships.upsert({
      userId: USER_A,
      orgId: ORG_1,
      capabilities: ['desk.read'],
      updatedAt: T1,
    });
    expect(await memberships.findByUserAndOrg(USER_A, ORG_1)).toEqual({
      userId: USER_A,
      orgId: ORG_1,
      capabilities: ['desk.read'],
      updatedAt: T1,
    });
    expect(await memberships.listByOrg(ORG_1)).toHaveLength(1);
    expect(await memberships.findByUserAndOrg(USER_A, ORG_2)).toBeNull();
  });

  test('composite identity separates users and orgs in list results', async () => {
    await seedUser(fixture.provider, USER_A);
    await seedUser(fixture.provider, USER_B);
    const memberships = new MembershipRepositoryAdapter(fixture.provider);
    await memberships.upsert({ userId: USER_A, orgId: ORG_1, capabilities: ['a'], updatedAt: T0 });
    await memberships.upsert({ userId: USER_A, orgId: ORG_2, capabilities: ['b'], updatedAt: T1 });
    await memberships.upsert({ userId: USER_B, orgId: ORG_1, capabilities: ['c'], updatedAt: T2 });

    expect(sortByUserAndOrg(await memberships.listByOrg(ORG_1))).toEqual([
      { userId: USER_A, orgId: ORG_1, capabilities: ['a'], updatedAt: T0 },
      { userId: USER_B, orgId: ORG_1, capabilities: ['c'], updatedAt: T2 },
    ]);
    expect(await memberships.listByOrg(ORG_2)).toEqual([
      { userId: USER_A, orgId: ORG_2, capabilities: ['b'], updatedAt: T1 },
    ]);
    expect(sortByUserAndOrg(await memberships.listByUser(USER_A))).toEqual([
      { userId: USER_A, orgId: ORG_1, capabilities: ['a'], updatedAt: T0 },
      { userId: USER_A, orgId: ORG_2, capabilities: ['b'], updatedAt: T1 },
    ]);
    expect(await memberships.listByOrg('org-missing')).toEqual([]);
  });

  test('upsertSync skips equal or older rows and applies newer ones', async () => {
    await seedUser(fixture.provider, USER_A);
    const memberships = new MembershipRepositoryAdapter(fixture.provider);
    const record = { userId: USER_A, orgId: ORG_1, capabilities: ['a'], updatedAt: T1 };

    await memberships.upsertSync(record);
    expect(await memberships.findByUserAndOrg(USER_A, ORG_1)).toEqual(record);

    await memberships.upsertSync({ ...record, capabilities: ['older'], updatedAt: T0 });
    expect(await memberships.findByUserAndOrg(USER_A, ORG_1)).toEqual(record);

    await memberships.upsertSync({ ...record, capabilities: ['equal'], updatedAt: T1 });
    expect(await memberships.findByUserAndOrg(USER_A, ORG_1)).toEqual(record);

    await memberships.upsertSync({ ...record, capabilities: ['newer'], updatedAt: T2 });
    expect(await memberships.findByUserAndOrg(USER_A, ORG_1)).toEqual({
      ...record,
      capabilities: ['newer'],
      updatedAt: T2,
    });
  });

  test('remove deletes exactly one composite pair and is idempotent', async () => {
    await seedUser(fixture.provider, USER_A);
    await seedUser(fixture.provider, USER_B);
    const memberships = new MembershipRepositoryAdapter(fixture.provider);
    await memberships.upsert({ userId: USER_A, orgId: ORG_1, capabilities: ['a'], updatedAt: T0 });
    await memberships.upsert({ userId: USER_A, orgId: ORG_2, capabilities: ['b'], updatedAt: T0 });
    await memberships.upsert({ userId: USER_B, orgId: ORG_1, capabilities: ['c'], updatedAt: T0 });

    await memberships.remove(USER_A, ORG_1);
    expect(await memberships.findByUserAndOrg(USER_A, ORG_1)).toBeNull();
    expect(await memberships.findByUserAndOrg(USER_A, ORG_2)).not.toBeNull();
    expect(await memberships.listByOrg(ORG_1)).toEqual([
      { userId: USER_B, orgId: ORG_1, capabilities: ['c'], updatedAt: T0 },
    ]);

    await memberships.remove(USER_A, ORG_1);
    expect(await memberships.listByUser(USER_A)).toHaveLength(1);
    expect(await memberships.listByOrg(ORG_1)).toHaveLength(1);
  });
});

describe('login attempts', () => {
  test('listSince filters strictly after the bound and orders by time', async () => {
    const attempts = new LoginAttemptStoreAdapter(fixture.provider);
    await attempts.record('ann', T2);
    await attempts.record('ann', T0);
    await attempts.record('ann', T3);
    await attempts.record('bob', T1);

    expect(await attempts.listSince('ann', '2025-12-31T00:00:00.000Z')).toEqual([
      { login: 'ann', at: T0 },
      { login: 'ann', at: T2 },
      { login: 'ann', at: T3 },
    ]);
    expect(await attempts.listSince('ann', T1)).toEqual([
      { login: 'ann', at: T2 },
      { login: 'ann', at: T3 },
    ]);
    expect(await attempts.listSince('ann', T3)).toEqual([]);
    expect(await attempts.listSince('nobody', T0)).toEqual([]);
  });

  test('clear removes every attempt for one login only', async () => {
    const attempts = new LoginAttemptStoreAdapter(fixture.provider);
    await attempts.record('ann', T0);
    await attempts.record('ann', T1);
    await attempts.record('bob', T0);

    await attempts.clear('ann');
    expect(await attempts.listSince('ann', '2025-01-01T00:00:00.000Z')).toEqual([]);
    expect(await attempts.listSince('bob', '2025-01-01T00:00:00.000Z')).toEqual([
      { login: 'bob', at: T0 },
    ]);
  });
});

describe('identity audit', () => {
  test('append persists the exact row shape including a null reason', async () => {
    const audit = new IdentityAuditAdapter(fixture.provider);
    await audit.append({
      id: 'audit-1',
      at: T0,
      actorKind: 'anonymous',
      actorId: 'ann',
      action: 'owner_init',
      result: 'ok',
      reason: null,
    });
    await audit.append({
      id: 'audit-2',
      at: T1,
      actorKind: 'user',
      actorId: USER_A,
      action: 'refresh',
      result: 'ok',
      reason: 'scheduled',
    });

    const { kysely } = await fixture.provider.openIdentity();
    const rows = (
      await kysely.selectFrom('identity_audit').selectAll().orderBy('id', 'asc').execute()
    ).map((row) => ({
      id: row.id,
      at: row.at,
      actorKind: row.actor_kind,
      actorId: row.actor_id,
      action: row.action,
      result: row.result,
      reason: row.reason,
    }));
    expect(rows).toEqual([
      {
        id: 'audit-1',
        at: T0,
        actorKind: 'anonymous',
        actorId: 'ann',
        action: 'owner_init',
        result: 'ok',
        reason: null,
      },
      {
        id: 'audit-2',
        at: T1,
        actorKind: 'user',
        actorId: USER_A,
        action: 'refresh',
        result: 'ok',
        reason: 'scheduled',
      },
    ]);
  });
});
