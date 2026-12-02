import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { asc } from 'drizzle-orm';
import { identityAudit } from './identity.schema.ts';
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
import { withIdentitySqlite } from './identity-sqlite-session.ts';
import { MembershipRepositoryAdapter } from './membership-repository.adapter.ts';
import { LoginAttemptStoreAdapter, UserRepositoryAdapter } from './user-repository.adapter.ts';

let fixture: IdentityDbFixture;

beforeEach(() => {
  fixture = createIdentityDbFixture();
});

afterEach(() => {
  fixture.dispose();
});

describe('users', () => {
  test('insert roundtrips exact fields with null profile defaults', () => {
    const users = new UserRepositoryAdapter(fixture.layout);
    users.insert({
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
      createdAt: T0,
      updatedAt: T0,
    };
    expect(users.findByLogin('ann')).toEqual(expected);
    expect(users.findById(USER_A)).toEqual(expected);
    expect(users.findByLogin('Ann')).toBeNull();
    expect(users.findByLogin('missing')).toBeNull();
    expect(users.findById('missing')).toBeNull();
  });

  test('updatePasswordHash and updateProfile touch only their columns', () => {
    const users = new UserRepositoryAdapter(fixture.layout);
    users.insert({
      id: USER_A,
      login: 'ann',
      name: 'Ann',
      passwordHash: 'hash-ann',
      createdAt: T0,
    });

    users.updatePasswordHash(USER_A, 'hash-2', T1);
    expect(users.findById(USER_A)).toEqual({
      id: USER_A,
      login: 'ann',
      name: 'Ann',
      avatar: null,
      color: null,
      passwordHash: 'hash-2',
      createdAt: T0,
      updatedAt: T1,
    });

    users.updateProfile({
      id: USER_A,
      name: 'Ann B',
      avatar: 'https://example.test/avatar.png',
      color: 'blue',
      updatedAt: T2,
    });
    expect(users.findById(USER_A)).toEqual({
      id: USER_A,
      login: 'ann',
      name: 'Ann B',
      avatar: 'https://example.test/avatar.png',
      color: 'blue',
      passwordHash: 'hash-2',
      createdAt: T0,
      updatedAt: T2,
    });

    users.updateProfile({ id: USER_A, name: 'Ann C', avatar: null, color: null, updatedAt: T3 });
    expect(users.findById(USER_A)?.avatar).toBeNull();
    expect(users.findById(USER_A)?.color).toBeNull();
    expect(users.findById(USER_A)?.name).toBe('Ann C');
    expect(users.findById(USER_A)?.updatedAt).toBe(T3);
  });

  test('count reflects rows and duplicate login is rejected', () => {
    const users = new UserRepositoryAdapter(fixture.layout);
    expect(users.count()).toBe(0);
    users.insert({ id: USER_A, login: 'ann', name: 'Ann', passwordHash: 'h', createdAt: T0 });
    users.insert({ id: USER_B, login: 'bob', name: 'Bob', passwordHash: 'h', createdAt: T0 });
    expect(users.count()).toBe(2);

    expect(() =>
      users.insert({ id: 'other', login: 'ann', name: 'Ann 2', passwordHash: 'h', createdAt: T1 }),
    ).toThrow();
    expect(users.count()).toBe(2);
    expect(users.findByLogin('ann')?.id).toBe(USER_A);
    expect(users.findById('other')).toBeNull();
  });

  test('upsertSync inserts, updates only newer rows and keeps equal timestamps', () => {
    const users = new UserRepositoryAdapter(fixture.layout);
    const synced = {
      id: USER_A,
      login: 'ann',
      name: 'Ann',
      avatar: 'https://example.test/a.png',
      color: 'green' as const,
      passwordHash: 'hash-1',
      createdAt: T0,
      updatedAt: T1,
    };

    users.upsertSync(synced);
    expect(users.findById(USER_A)).toEqual(synced);

    users.upsertSync({ ...synced, name: 'Stale', updatedAt: T0 });
    expect(users.findById(USER_A)).toEqual(synced);

    users.upsertSync({ ...synced, name: 'Equal', updatedAt: T1 });
    expect(users.findById(USER_A)).toEqual(synced);

    users.upsertSync({ ...synced, name: 'Newer', updatedAt: T2 });
    expect(users.findById(USER_A)).toEqual({ ...synced, name: 'Newer', updatedAt: T2 });
  });
});

describe('memberships', () => {
  test('upsert stores capabilities and replaces the composite row', () => {
    seedUser(fixture.layout, USER_A);
    const memberships = new MembershipRepositoryAdapter(fixture.layout);

    memberships.upsert({
      userId: USER_A,
      orgId: ORG_1,
      capabilities: ['desk.read', 'member.invite'],
      updatedAt: T0,
    });
    expect(memberships.findByUserAndOrg(USER_A, ORG_1)).toEqual({
      userId: USER_A,
      orgId: ORG_1,
      capabilities: ['desk.read', 'member.invite'],
      updatedAt: T0,
    });

    memberships.upsert({
      userId: USER_A,
      orgId: ORG_1,
      capabilities: ['desk.read'],
      updatedAt: T1,
    });
    expect(memberships.findByUserAndOrg(USER_A, ORG_1)).toEqual({
      userId: USER_A,
      orgId: ORG_1,
      capabilities: ['desk.read'],
      updatedAt: T1,
    });
    expect(memberships.listByOrg(ORG_1)).toHaveLength(1);
    expect(memberships.findByUserAndOrg(USER_A, ORG_2)).toBeNull();
  });

  test('composite identity separates users and orgs in list results', () => {
    seedUser(fixture.layout, USER_A);
    seedUser(fixture.layout, USER_B);
    const memberships = new MembershipRepositoryAdapter(fixture.layout);
    memberships.upsert({ userId: USER_A, orgId: ORG_1, capabilities: ['a'], updatedAt: T0 });
    memberships.upsert({ userId: USER_A, orgId: ORG_2, capabilities: ['b'], updatedAt: T1 });
    memberships.upsert({ userId: USER_B, orgId: ORG_1, capabilities: ['c'], updatedAt: T2 });

    expect(sortByUserAndOrg(memberships.listByOrg(ORG_1))).toEqual([
      { userId: USER_A, orgId: ORG_1, capabilities: ['a'], updatedAt: T0 },
      { userId: USER_B, orgId: ORG_1, capabilities: ['c'], updatedAt: T2 },
    ]);
    expect(memberships.listByOrg(ORG_2)).toEqual([
      { userId: USER_A, orgId: ORG_2, capabilities: ['b'], updatedAt: T1 },
    ]);
    expect(sortByUserAndOrg(memberships.listByUser(USER_A))).toEqual([
      { userId: USER_A, orgId: ORG_1, capabilities: ['a'], updatedAt: T0 },
      { userId: USER_A, orgId: ORG_2, capabilities: ['b'], updatedAt: T1 },
    ]);
    expect(memberships.listByOrg('org-missing')).toEqual([]);
  });

  test('upsertSync skips equal or older rows and applies newer ones', () => {
    seedUser(fixture.layout, USER_A);
    const memberships = new MembershipRepositoryAdapter(fixture.layout);
    const record = { userId: USER_A, orgId: ORG_1, capabilities: ['a'], updatedAt: T1 };

    memberships.upsertSync(record);
    expect(memberships.findByUserAndOrg(USER_A, ORG_1)).toEqual(record);

    memberships.upsertSync({ ...record, capabilities: ['older'], updatedAt: T0 });
    expect(memberships.findByUserAndOrg(USER_A, ORG_1)).toEqual(record);

    memberships.upsertSync({ ...record, capabilities: ['equal'], updatedAt: T1 });
    expect(memberships.findByUserAndOrg(USER_A, ORG_1)).toEqual(record);

    memberships.upsertSync({ ...record, capabilities: ['newer'], updatedAt: T2 });
    expect(memberships.findByUserAndOrg(USER_A, ORG_1)).toEqual({
      ...record,
      capabilities: ['newer'],
      updatedAt: T2,
    });
  });

  test('remove deletes exactly one composite pair and is idempotent', () => {
    seedUser(fixture.layout, USER_A);
    seedUser(fixture.layout, USER_B);
    const memberships = new MembershipRepositoryAdapter(fixture.layout);
    memberships.upsert({ userId: USER_A, orgId: ORG_1, capabilities: ['a'], updatedAt: T0 });
    memberships.upsert({ userId: USER_A, orgId: ORG_2, capabilities: ['b'], updatedAt: T0 });
    memberships.upsert({ userId: USER_B, orgId: ORG_1, capabilities: ['c'], updatedAt: T0 });

    memberships.remove(USER_A, ORG_1);
    expect(memberships.findByUserAndOrg(USER_A, ORG_1)).toBeNull();
    expect(memberships.findByUserAndOrg(USER_A, ORG_2)).not.toBeNull();
    expect(memberships.listByOrg(ORG_1)).toEqual([
      { userId: USER_B, orgId: ORG_1, capabilities: ['c'], updatedAt: T0 },
    ]);

    memberships.remove(USER_A, ORG_1);
    expect(memberships.listByUser(USER_A)).toHaveLength(1);
    expect(memberships.listByOrg(ORG_1)).toHaveLength(1);
  });
});

describe('login attempts', () => {
  test('listSince filters strictly after the bound and orders by time', () => {
    const attempts = new LoginAttemptStoreAdapter(fixture.layout);
    attempts.record('ann', T2);
    attempts.record('ann', T0);
    attempts.record('ann', T3);
    attempts.record('bob', T1);

    expect(attempts.listSince('ann', '2025-12-31T00:00:00.000Z')).toEqual([
      { login: 'ann', at: T0 },
      { login: 'ann', at: T2 },
      { login: 'ann', at: T3 },
    ]);
    expect(attempts.listSince('ann', T1)).toEqual([
      { login: 'ann', at: T2 },
      { login: 'ann', at: T3 },
    ]);
    expect(attempts.listSince('ann', T3)).toEqual([]);
    expect(attempts.listSince('nobody', T0)).toEqual([]);
  });

  test('clear removes every attempt for one login only', () => {
    const attempts = new LoginAttemptStoreAdapter(fixture.layout);
    attempts.record('ann', T0);
    attempts.record('ann', T1);
    attempts.record('bob', T0);

    attempts.clear('ann');
    expect(attempts.listSince('ann', '2025-01-01T00:00:00.000Z')).toEqual([]);
    expect(attempts.listSince('bob', '2025-01-01T00:00:00.000Z')).toEqual([
      { login: 'bob', at: T0 },
    ]);
  });
});

describe('identity audit', () => {
  test('append persists the exact row shape including a null reason', () => {
    const audit = new IdentityAuditAdapter(fixture.layout);
    audit.append({
      id: 'audit-1',
      at: T0,
      actorKind: 'anonymous',
      actorId: 'ann',
      action: 'owner_init',
      result: 'ok',
      reason: null,
    });
    audit.append({
      id: 'audit-2',
      at: T1,
      actorKind: 'user',
      actorId: USER_A,
      action: 'refresh',
      result: 'ok',
      reason: 'scheduled',
    });

    const rows = withIdentitySqlite(fixture.layout, (db) =>
      db.select().from(identityAudit).orderBy(asc(identityAudit.id)).all(),
    );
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
