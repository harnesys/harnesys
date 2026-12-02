import { afterAll, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { hashToken } from '../../application/identity/hash-token.ts';
import { InitOwnerUseCase } from '../../application/identity/init-owner.use-case.ts';
import { LoginUseCase } from '../../application/identity/login.use-case.ts';
import { RefreshSessionUseCase } from '../../application/identity/refresh-session.use-case.ts';
import { PostgresPersistenceProvider } from '../persistence/postgres/postgres-persistence-provider.ts';
import {
  DATABASE_URL,
  postgresConfig,
  RUN_POSTGRES,
  uniqueId,
} from '../persistence/postgres/postgres-run-path.fixture.ts';
import { createPostgresIdentityFixture } from './identity-sqlite.postgres.fixture.ts';

const describePostgres = RUN_POSTGRES ? describe : describe.skip;

const T0 = '2026-01-01T00:00:00.000Z';
const T1 = '2026-01-01T00:01:00.000Z';
const T2 = '2026-01-01T00:02:00.000Z';
const T3 = '2026-01-01T00:03:00.000Z';

describePostgres('identity store on Postgres', () => {
  const fixture = createPostgresIdentityFixture(DATABASE_URL);
  const {
    provider,
    users,
    attempts,
    memberships,
    sessions,
    invites,
    links,
    audit,
    hasher,
    tickets,
  } = fixture;

  afterAll(() => fixture.dispose());

  test('runs the identity migration once and creates the nine tables', async () => {
    const session = await provider.openIdentity();
    expect(session.dialect).toBe('postgres');
    const ledger = await sql<{ version: string }>`
      SELECT version FROM identity_schema_migrations ORDER BY version
    `.execute(session.kysely);
    expect(ledger.rows.map((row) => row.version)).toEqual(['0001_identity']);

    const tables = await sql<{ table_name: string }>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name IN (
          'users', 'memberships', 'sessions', 'consumed_refreshes', 'login_attempts',
          'identity_audit', 'identity_links', 'identity_link_codes', 'user_invites'
        )
      ORDER BY table_name
    `.execute(session.kysely);
    expect(tables.rows.map((row) => row.table_name)).toEqual([
      'consumed_refreshes',
      'identity_audit',
      'identity_link_codes',
      'identity_links',
      'login_attempts',
      'memberships',
      'sessions',
      'user_invites',
      'users',
    ]);

    const indexes = await sql<{ indexname: string }>`
      SELECT indexname FROM pg_indexes
      WHERE schemaname = 'public'
        AND indexname IN (
          'users_login_unique', 'memberships_org_idx', 'sessions_refresh_hash_unique',
          'sessions_access_hash_unique', 'sessions_family_idx', 'sessions_user_idx',
          'login_attempts_login_idx', 'user_invites_code_hash_unique', 'user_invites_org_idx',
          'identity_links_identity_unique', 'identity_link_codes_expiry_idx'
        )
    `.execute(session.kysely);
    expect(indexes.rows).toHaveLength(11);

    const orgColumns = await sql<{ table_name: string }>`
      SELECT table_name FROM information_schema.columns
      WHERE table_schema = 'public' AND column_name = 'org_id'
        AND table_name IN ('users', 'memberships', 'sessions', 'user_invites')
      ORDER BY table_name
    `.execute(session.kysely);
    expect(orgColumns.rows.map((row) => row.table_name)).toEqual([
      'memberships',
      'sessions',
      'user_invites',
    ]);

    const second = new PostgresPersistenceProvider(postgresConfig(DATABASE_URL));
    try {
      await second.openIdentity();
      const applied = await sql<{ version: string }>`
        SELECT version FROM identity_schema_migrations
      `.execute(session.kysely);
      expect(applied.rows).toHaveLength(1);
    } finally {
      await second.onModuleDestroy();
    }
  });

  test('owner init, login, refresh, and session listing run on Postgres', async () => {
    const login = uniqueId('p4-identity-owner');
    const password = 'owner-password-1';
    const init = new InitOwnerUseCase(users, hasher, audit);
    const { userId } = await init.execute({ login, name: 'Owner', password });
    fixture.trackUser(login, userId);
    expect(await users.findByLogin(login)).toMatchObject({ id: userId, name: 'Owner' });

    const signIn = new LoginUseCase(users, attempts, sessions, hasher, audit);
    const tokens = await signIn.execute({ login, password });
    const created = await sessions.findByAccessHash(await hashToken(tokens.accessToken));
    expect(created).toMatchObject({ userId, orgId: '' });
    expect(await sessions.findByRefreshHash(await hashToken(tokens.refreshToken))).not.toBeNull();

    const refreshed = await new RefreshSessionUseCase(sessions, audit).execute({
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

  test('memberships stay scoped to their user and org', async () => {
    const userA = await fixture.seedUser('member-a');
    const userB = await fixture.seedUser('member-b');
    const orgA = fixture.orgId('member-a');
    const orgB = fixture.orgId('member-b');

    await memberships.upsert({
      userId: userA,
      orgId: orgA,
      capabilities: ['desk.read'],
      updatedAt: T0,
    });
    await memberships.upsert({
      userId: userA,
      orgId: orgB,
      capabilities: ['admin'],
      updatedAt: T1,
    });
    await memberships.upsert({
      userId: userB,
      orgId: orgB,
      capabilities: ['desk.write'],
      updatedAt: T2,
    });
    expect(await memberships.findByUserAndOrg(userA, orgA)).toEqual({
      userId: userA,
      orgId: orgA,
      capabilities: ['desk.read'],
      updatedAt: T0,
    });
    expect((await memberships.listByOrg(orgB)).map((row) => row.userId).sort()).toEqual(
      [userA, userB].sort(),
    );
    expect(await memberships.listByUser(userA)).toHaveLength(2);

    await memberships.upsert({
      userId: userA,
      orgId: orgA,
      capabilities: ['desk.read', 'member.invite'],
      updatedAt: T3,
    });
    expect((await memberships.findByUserAndOrg(userA, orgA))?.capabilities).toEqual([
      'desk.read',
      'member.invite',
    ]);
    await memberships.remove(userA, orgA);
    expect(await memberships.findByUserAndOrg(userA, orgA)).toBeNull();
    expect(await memberships.listByUser(userA)).toHaveLength(1);
  });

  test('invites are listed and removed by their own org only', async () => {
    const owner = await fixture.seedUser('invite-owner');
    const orgA = fixture.orgId('invite-a');
    const orgB = fixture.orgId('invite-b');
    const inviteA = uniqueId('invite-a');
    const inviteB = uniqueId('invite-b');
    const hashA = uniqueId('hash-code-a');
    const hashB = uniqueId('hash-code-b');
    await invites.insert({
      id: inviteA,
      orgId: orgA,
      code: 'code-a',
      codeHash: hashA,
      capabilities: ['desk.read'],
      createdAt: T0,
      expiresAt: T3,
      createdBy: owner,
    });
    await invites.insert({
      id: inviteB,
      orgId: orgB,
      code: 'code-b',
      codeHash: hashB,
      capabilities: ['admin'],
      createdAt: T1,
      expiresAt: T3,
      createdBy: owner,
    });

    expect(await invites.findByCodeHash(hashA)).toMatchObject({
      id: inviteA,
      orgId: orgA,
      usedAt: null,
    });
    expect((await invites.listByOrg(orgA)).map((row) => row.id)).toEqual([inviteA]);
    expect(await invites.remove(orgA, inviteB)).toBe(false);
    await invites.markUsed(inviteA, T2);
    expect((await invites.findByCodeHash(hashA))?.usedAt).toBe(T2);
    expect(await invites.remove(orgA, inviteA)).toBe(false);
    expect(await invites.remove(orgB, inviteB)).toBe(true);
    expect(await invites.listByOrg(orgB)).toEqual([]);
  });

  test('identity links and link codes resolve the linked user', async () => {
    const userA = await fixture.seedUser('link-a');
    const userB = await fixture.seedUser('link-b');
    const linked = await links.link({
      userId: userA,
      provider: 'telegram',
      providerUserId: 'tg-42',
      displayName: 'Alice',
      handle: 'alice',
      at: T0,
    });
    expect(linked).toEqual({
      userId: userA,
      provider: 'telegram',
      providerUserId: 'tg-42',
      displayName: 'Alice',
      handle: 'alice',
      createdAt: T0,
      updatedAt: T0,
    });
    expect(await links.findByIdentity('telegram', 'tg-42')).toEqual(linked);
    expect(await links.findForUser(userB, 'telegram')).toBeNull();

    await links.issueCode({
      userId: userA,
      provider: 'telegram',
      codeHash: 'code-valid',
      expiresAt: T2,
      at: T0,
    });
    expect(
      await links.consumeCode({ provider: 'telegram', codeHash: 'code-valid', at: T1 }),
    ).toEqual({ userId: userA });
    expect(
      await links.consumeCode({ provider: 'telegram', codeHash: 'code-valid', at: T1 }),
    ).toBeNull();

    await links.unlink(userA, 'telegram');
    expect(await links.findForUser(userA, 'telegram')).toBeNull();
    expect(await links.listByUser(userA)).toEqual([]);
  });

  test('audit rows append to the global identity table', async () => {
    const user = await fixture.seedUser('audit');
    await audit.append({
      id: randomUUID(),
      at: T1,
      actorKind: 'user',
      actorId: user,
      action: 'profile_updated',
      result: 'ok',
      reason: null,
    });
    const identity = await provider.openIdentity();
    const rows = await identity.kysely
      .selectFrom('identity_audit')
      .selectAll()
      .where('actor_id', '=', user)
      .execute();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actor_kind: 'user',
      action: 'profile_updated',
      result: 'ok',
      reason: null,
    });
  });

  test('ticket keys ensure and rotate per org', async () => {
    const orgA = fixture.orgId('ticket-a');
    const orgB = fixture.orgId('ticket-b');
    expect(await tickets.get(orgA)).toBeNull();
    const keyA = await tickets.ensure(orgA);
    const keyB = await tickets.ensure(orgB);
    expect(keyA).toMatch(/^[0-9a-f]{64}$/);
    expect(keyA).not.toBe(keyB);
    expect(await tickets.ensure(orgA)).toBe(keyA);
    expect(await tickets.get(orgB)).toBe(keyB);

    const rotated = await tickets.rotate(orgA);
    expect(rotated).not.toBe(keyA);
    expect(await tickets.get(orgA)).toBe(rotated);
    expect(await tickets.get(orgB)).toBe(keyB);
    const session = await provider.openOrg(orgA);
    const row = await session.kysely
      .selectFrom('org_ticket_keys')
      .selectAll()
      .where('org_id', '=', orgA)
      .executeTakeFirstOrThrow();
    expect(row.key).toBe(rotated);
    expect(typeof row.created_at).toBe('string');
    expect(typeof row.rotated_at).toBe('string');
  });
});
