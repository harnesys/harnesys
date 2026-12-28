import { describe, expect, test } from 'bun:test';
import { ConflictException, ForbiddenException } from '@harnesys/brix';
import { UserInviteInvalidException } from '../../domain/identity/identity.error.ts';
import { ROLE_PRESETS } from '../../domain/identity/role-presets.ts';
import {
  type LoginAttemptRow,
  LoginAttemptStore,
} from '../../domain/identity/user-repository.port.ts';
import { AcceptUserInviteUseCase } from './accept-user-invite.use-case.ts';
import { hashToken } from './hash-token.ts';
import {
  EXPIRES,
  MemoryInvites,
  MemoryMemberships,
  MemoryUsers,
  makePrincipal,
  NOW,
  ORG_A,
  ORG_B,
  PlainHasher,
  RollbackTransaction,
} from './identity-privileges.fixture.ts';
import { IssueUserInviteUseCase } from './issue-user-invite.use-case.ts';

describe('IssueUserInviteUseCase privilege ceiling', () => {
  test('admin and custom users cannot issue invites with capabilities they do not hold', async () => {
    const invites = new MemoryInvites();
    const useCase = new IssueUserInviteUseCase(invites, { append: async () => {} });

    await expect(
      useCase.execute({
        principal: makePrincipal('u-admin', ROLE_PRESETS.admin),
        orgId: ORG_A,
        capabilities: [...ROLE_PRESETS.owner],
        now: NOW,
      }),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      useCase.execute({
        principal: makePrincipal('u-custom', ['org.read', 'member.invite']),
        orgId: ORG_A,
        capabilities: ['org.read', 'source.write'],
        now: NOW,
      }),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      useCase.execute({
        principal: makePrincipal('u-host', [...ROLE_PRESETS.owner, 'host.promote'], true),
        orgId: ORG_A,
        capabilities: [...ROLE_PRESETS.owner, 'host.promote'],
        now: NOW,
      }),
    ).rejects.toThrow(ForbiddenException);

    expect(invites.rows).toHaveLength(0);
  });

  test('owner and admin can issue invites within their own capability set', async () => {
    const invites = new MemoryInvites();
    const useCase = new IssueUserInviteUseCase(invites, { append: async () => {} });

    const ownerIssued = await useCase.execute({
      principal: makePrincipal('u-owner', ROLE_PRESETS.owner),
      orgId: ORG_A,
      capabilities: [...ROLE_PRESETS.owner],
      now: NOW,
    });
    const adminIssued = await useCase.execute({
      principal: makePrincipal('u-admin', ROLE_PRESETS.admin),
      orgId: ORG_A,
      capabilities: [...ROLE_PRESETS.operator],
      now: NOW,
    });

    expect(ownerIssued.code).toBeTruthy();
    expect(adminIssued.code).toBeTruthy();
    expect(invites.rows).toHaveLength(2);
  });
});

describe('AcceptUserInviteUseCase safety', () => {
  class MemoryAttempts extends LoginAttemptStore {
    readonly rows: LoginAttemptRow[] = [];

    async record(login: string, at: string): Promise<void> {
      this.rows.push({ login, at });
    }

    async listSince(login: string, sinceIso: string): Promise<LoginAttemptRow[]> {
      return this.rows.filter((row) => row.login === login && row.at > sinceIso);
    }

    async clear(login: string): Promise<void> {
      this.rows.splice(0, this.rows.length, ...this.rows.filter((row) => row.login !== login));
    }
  }

  function setupAccept() {
    const invites = new MemoryInvites();
    const users = new MemoryUsers();
    const memberships = new MemoryMemberships();
    const attempts = new MemoryAttempts();
    const hasher = new PlainHasher();
    const transactions = new RollbackTransaction(invites, users, memberships);
    const accept = new AcceptUserInviteUseCase(
      invites,
      users,
      memberships,
      hasher,
      { append: async () => {} },
      transactions,
      { afterUserWrite: async () => {} } as never,
      attempts,
    );
    return { invites, users, memberships, attempts, accept };
  }

  test('strips legacy host.promote on accept and rejects invite with only host.promote', async () => {
    const { invites, memberships, accept } = setupAccept();
    await invites.insert({
      id: 'inv-legacy',
      orgId: ORG_A,
      code: 'legacy-code',
      codeHash: await hashToken('legacy-code'),
      capabilities: [...ROLE_PRESETS.owner, 'host.promote'],
      createdAt: NOW,
      expiresAt: EXPIRES,
      createdBy: 'u-owner',
    });
    await invites.insert({
      id: 'inv-only-host',
      orgId: ORG_A,
      code: 'only-host-code',
      codeHash: await hashToken('only-host-code'),
      capabilities: ['host.promote'],
      createdAt: NOW,
      expiresAt: EXPIRES,
      createdBy: 'u-owner',
    });

    const accepted = await accept.execute({
      code: 'legacy-code',
      login: 'new-owner',
      password: 'secret',
      now: NOW,
    });
    const membership = await memberships.findByUserAndOrg(accepted.userId, ORG_A);
    expect(membership?.capabilities).toEqual(ROLE_PRESETS.owner);
    expect(membership?.capabilities).not.toContain('host.promote');

    await expect(
      accept.execute({
        code: 'only-host-code',
        login: 'another-user',
        password: 'secret',
        now: NOW,
      }),
    ).rejects.toThrow(UserInviteInvalidException);
    expect((await invites.findByCodeHash(await hashToken('only-host-code')))?.usedAt).toBeNull();
  });

  test('refuses accepting an invite for an org the user already belongs to without burning the invite', async () => {
    const { invites, users, memberships, accept } = setupAccept();
    await users.insert({
      id: 'u-existing',
      login: 'alice',
      name: 'Alice',
      passwordHash: 'pw$alice-pw',
      createdAt: NOW,
    });
    await memberships.upsert({
      userId: 'u-existing',
      orgId: ORG_A,
      capabilities: ROLE_PRESETS.owner,
      updatedAt: NOW,
    });
    await invites.insert({
      id: 'inv-viewer',
      orgId: ORG_A,
      code: 'viewer-code',
      codeHash: await hashToken('viewer-code'),
      capabilities: ROLE_PRESETS.viewer,
      createdAt: NOW,
      expiresAt: EXPIRES,
      createdBy: 'u-owner',
    });

    await expect(
      accept.execute({
        code: 'viewer-code',
        login: 'alice',
        password: 'alice-pw',
        now: NOW,
      }),
    ).rejects.toThrow(ConflictException);

    expect((await memberships.findByUserAndOrg('u-existing', ORG_A))?.capabilities).toEqual(
      ROLE_PRESETS.owner,
    );
    expect((await invites.findByCodeHash(await hashToken('viewer-code')))?.usedAt).toBeNull();
  });

  test('allows an existing user to join a second org or rejoin after removal', async () => {
    const { invites, users, memberships, accept } = setupAccept();
    await users.insert({
      id: 'u-existing',
      login: 'bob',
      name: 'Bob',
      passwordHash: 'pw$bob-pw',
      createdAt: NOW,
    });
    await memberships.upsert({
      userId: 'u-existing',
      orgId: ORG_A,
      capabilities: ROLE_PRESETS.operator,
      updatedAt: NOW,
    });
    await invites.insert({
      id: 'inv-org-b',
      orgId: ORG_B,
      code: 'org-b-code',
      codeHash: await hashToken('org-b-code'),
      capabilities: ROLE_PRESETS.viewer,
      createdAt: NOW,
      expiresAt: EXPIRES,
      createdBy: 'u-owner-b',
    });

    const joinedB = await accept.execute({
      code: 'org-b-code',
      login: 'bob',
      password: 'bob-pw',
      now: NOW,
    });
    expect(joinedB).toEqual({ userId: 'u-existing', orgId: ORG_B });
    expect((await memberships.findByUserAndOrg('u-existing', ORG_B))?.capabilities).toEqual(
      ROLE_PRESETS.viewer,
    );

    await memberships.remove('u-existing', ORG_A);
    await invites.insert({
      id: 'inv-rejoin-a',
      orgId: ORG_A,
      code: 'rejoin-a-code',
      codeHash: await hashToken('rejoin-a-code'),
      capabilities: ROLE_PRESETS.admin,
      createdAt: NOW,
      expiresAt: EXPIRES,
      createdBy: 'u-owner-a',
    });

    const rejoinedA = await accept.execute({
      code: 'rejoin-a-code',
      login: 'bob',
      password: 'bob-pw',
      now: NOW,
    });
    expect(rejoinedA).toEqual({ userId: 'u-existing', orgId: ORG_A });
    expect((await memberships.findByUserAndOrg('u-existing', ORG_A))?.capabilities).toEqual(
      ROLE_PRESETS.admin,
    );
  });
});
