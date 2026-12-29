import { afterAll, describe, expect, test } from 'bun:test';
import { createMemoryActorDirectory } from '../../application/actors/actor-directory.fixture.ts';
import { AcceptUserInviteUseCase } from '../../application/identity/accept-user-invite.use-case.ts';
import { hashToken } from '../../application/identity/hash-token.ts';
import { InitOwnerUseCase } from '../../application/identity/init-owner.use-case.ts';
import { isTwoFactorChallenge, LoginUseCase } from '../../application/identity/login.use-case.ts';
import { RefreshSessionUseCase } from '../../application/identity/refresh-session.use-case.ts';
import type { SessionTokens } from '../../application/identity/session-tokens.ts';
import {
  OwnerAlreadyInitializedException,
  SessionReuseException,
  UserInviteInvalidException,
} from '../../domain/identity/identity.error.ts';
import {
  DATABASE_URL,
  RUN_POSTGRES,
  uniqueId,
} from '../persistence/postgres/postgres-run-path.fixture.ts';
import { createPostgresIdentityFixture } from './identity-sqlite.postgres.fixture.ts';
import { UserSecurityStoreAdapter } from './user-security.adapter.ts';

const describePostgres = RUN_POSTGRES ? describe : describe.skip;

const T0 = '2026-01-01T00:00:00.000Z';
const T1 = '2026-01-01T00:01:00.000Z';
const T3 = '2026-01-01T00:03:00.000Z';

describePostgres('identity concurrency on Postgres', () => {
  const fixture = createPostgresIdentityFixture(DATABASE_URL);
  const {
    provider,
    users,
    attempts,
    memberships,
    sessions,
    invites,
    audit,
    hasher,
    tickets,
    transactions,
    ownerInit,
  } = fixture;

  afterAll(() => fixture.dispose());

  test('concurrent owner init creates one owner and rejects the loser', async () => {
    const init = new InitOwnerUseCase(users, hasher, audit, ownerInit, transactions);
    const loginA = uniqueId('owner-race-a');
    const loginB = uniqueId('owner-race-b');
    const results = await Promise.allSettled([
      init.execute({ login: loginA, name: 'Owner A', password: 'owner-a-password', now: T0 }),
      init.execute({ login: loginB, name: 'Owner B', password: 'owner-b-password', now: T0 }),
    ]);
    const created = results.filter((result) => result.status === 'fulfilled');
    const failed = results.filter((result) => result.status === 'rejected');
    expect(created).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect(failed[0]?.reason).toBeInstanceOf(OwnerAlreadyInitializedException);
    expect(await users.count()).toBe(1);

    const candidates = await Promise.all([users.findByLogin(loginA), users.findByLogin(loginB)]);
    const owner = candidates.find((row) => row !== null);
    if (owner === undefined || owner === null) {
      throw new Error('concurrent owner init produced no owner');
    }
    const identity = await provider.openIdentity();
    const singleton = await identity.kysely.selectFrom('identity_singleton').selectAll().execute();
    expect(singleton).toEqual([{ name: 'owner', value: owner.id }]);

    await identity.kysely.deleteFrom('identity_singleton').where('name', '=', 'owner').execute();
    await identity.kysely
      .deleteFrom('identity_audit')
      .where('actor_id', 'in', [loginA, loginB])
      .execute();
    await identity.kysely.deleteFrom('users').where('id', '=', owner.id).execute();
    expect(await users.count()).toBe(0);
  });

  test('owner init, login, refresh, and session listing run on Postgres', async () => {
    const login = uniqueId('p4-identity-owner');
    const password = 'owner-password-1';
    const init = new InitOwnerUseCase(users, hasher, audit, ownerInit, transactions);
    const { userId } = await init.execute({ login, name: 'Owner', password });
    fixture.trackUser(login, userId);
    expect(await users.findByLogin(login)).toMatchObject({ id: userId, name: 'Owner' });

    const signIn = new LoginUseCase(
      users,
      attempts,
      sessions,
      hasher,
      audit,
      createMemoryActorDirectory().directory,
      new UserSecurityStoreAdapter(provider),
    );
    const outcome = await signIn.execute({ login, password });
    if (isTwoFactorChallenge(outcome)) {
      throw new Error('unexpected two-factor challenge');
    }
    const tokens = outcome;
    const created = await sessions.findByAccessHash(await hashToken(tokens.accessToken));
    expect(created).toMatchObject({ userId, orgId: '' });
    expect(await sessions.findByRefreshHash(await hashToken(tokens.refreshToken))).not.toBeNull();

    const refreshed = await new RefreshSessionUseCase(
      sessions,
      audit,
      transactions,
      createMemoryActorDirectory().directory,
    ).execute({
      refreshToken: tokens.refreshToken,
    });
    const rotated = await sessions.findByAccessHash(await hashToken(refreshed.accessToken));
    expect(rotated).toMatchObject({ userId, familyId: created?.familyId });
    expect(await sessions.findByRefreshHash(await hashToken(tokens.refreshToken))).toBeNull();
    expect(await sessions.findConsumedRefresh(await hashToken(tokens.refreshToken))).toMatchObject({
      familyId: created?.familyId,
    });
    const active = await sessions.listActiveByUser(userId);
    expect(active).toHaveLength(1);
    expect(active[0]).toMatchObject({ familyId: created?.familyId, userId });
  });

  test('concurrent refresh rotates once and reports reuse to the loser', async () => {
    const userId = await fixture.seedUser('refresh-race');
    const familyId = uniqueId('refresh-race-family');
    const refreshToken = uniqueId('refresh-race-token');
    await sessions.createFamily({
      id: uniqueId('refresh-race-session'),
      familyId,
      userId,
      orgId: '',
      refreshHash: await hashToken(refreshToken),
      accessHash: await hashToken(uniqueId('refresh-race-access')),
      createdAt: T0,
      lastUsedAt: T0,
      expiresAt: T3,
      absoluteExpiresAt: T3,
    });

    const refresh = new RefreshSessionUseCase(
      sessions,
      audit,
      transactions,
      createMemoryActorDirectory().directory,
    );
    const results = await Promise.allSettled([
      refresh.execute({ refreshToken, now: T1 }),
      refresh.execute({ refreshToken, now: T1 }),
    ]);
    const created = results.filter(
      (result): result is PromiseFulfilledResult<SessionTokens> => result.status === 'fulfilled',
    );
    const failed = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    expect(created).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect(failed[0]?.reason).toBeInstanceOf(SessionReuseException);
    const tokens = created[0]?.value;
    if (tokens === undefined) {
      throw new Error('concurrent refresh produced no tokens');
    }

    const identity = await provider.openIdentity();
    const rows = await identity.kysely
      .selectFrom('sessions')
      .selectAll()
      .where('family_id', '=', familyId)
      .execute();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      refresh_hash: await hashToken(tokens.refreshToken),
      access_hash: await hashToken(tokens.accessToken),
      revoked_reason: 'reuse',
    });
    expect(await sessions.findConsumedRefresh(await hashToken(refreshToken))).toMatchObject({
      familyId,
      consumedAt: T1,
    });
  });

  test('concurrent invite acceptance claims once and writes one membership', async () => {
    const createdBy = await fixture.seedUser('invite-race-owner');
    const orgId = fixture.orgId('invite-race-org');
    const code = uniqueId('invite-race-code');
    const inviteId = uniqueId('invite-race');
    await invites.insert({
      id: inviteId,
      orgId,
      code,
      codeHash: await hashToken(code),
      capabilities: ['desk.read'],
      createdAt: T0,
      expiresAt: T3,
      createdBy,
    });

    const accept = new AcceptUserInviteUseCase(
      invites,
      users,
      memberships,
      hasher,
      audit,
      transactions,
      createMemoryActorDirectory().directory,
      attempts,
    );
    const loginA = uniqueId('invite-race-a');
    const loginB = uniqueId('invite-race-b');
    const results = await Promise.allSettled([
      accept.execute({ code, login: loginA, password: 'invite-a-password', now: T1 }),
      accept.execute({ code, login: loginB, password: 'invite-b-password', now: T1 }),
    ]);
    const accepted = results.filter((result) => result.status === 'fulfilled');
    const failed = results.filter((result) => result.status === 'rejected');
    expect(accepted).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect(failed[0]?.reason).toBeInstanceOf(UserInviteInvalidException);

    for (const login of [loginA, loginB]) {
      const user = await users.findByLogin(login);
      fixture.trackUser(login, user?.id);
    }
    const createdUsers = await Promise.all([users.findByLogin(loginA), users.findByLogin(loginB)]);
    expect(createdUsers.filter((row) => row !== null)).toHaveLength(1);
    const members = await memberships.listByOrg(orgId);
    expect(members).toHaveLength(1);
    expect(members[0]?.capabilities).toEqual(['desk.read']);
    expect((await invites.findByCodeHash(await hashToken(code)))?.usedAt).toBe(T1);
  });

  test('concurrent ticket key ensure mints one key per org', async () => {
    const orgId = fixture.orgId('ticket-race-org');
    const [first, second] = await Promise.all([tickets.ensure(orgId), tickets.ensure(orgId)]);
    expect(first).toBe(second);

    const orgSession = await provider.openOrg(orgId);
    const rows = await orgSession.kysely
      .selectFrom('org_ticket_keys')
      .selectAll()
      .where('org_id', '=', orgId)
      .execute();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.key).toBe(first);
  });
});
