import { describe, expect, test } from 'bun:test';
import {
  AccountLockedException,
  InvalidCredentialsException,
  LoginRateLimitedException,
} from '../../domain/identity/identity.error.ts';
import { ROLE_PRESETS } from '../../domain/identity/role-presets.ts';
import { IdentityAuditAdapter } from '../../infra/identity-sqlite/identity-audit.adapter.ts';
import { createIdentityDbFixture } from '../../infra/identity-sqlite/identity-sqlite.characterization.fixture.ts';
import { MembershipRepositoryAdapter } from '../../infra/identity-sqlite/membership-repository.adapter.ts';
import { UserInviteRepositoryAdapter } from '../../infra/identity-sqlite/user-invite-repository.adapter.ts';
import {
  LoginAttemptStoreAdapter,
  UserRepositoryAdapter,
} from '../../infra/identity-sqlite/user-repository.adapter.ts';
import { IdentityTransactionStore } from '../../infra/persistence/transaction/identity-transaction.store.ts';
import { AcceptUserInviteUseCase } from './accept-user-invite.use-case.ts';
import { hashToken } from './hash-token.ts';
import { EXPIRES, NOW, ORG_A, PlainHasher } from './identity-privileges.fixture.ts';

describe('AcceptUserInviteUseCase password lockout', () => {
  test('persists failed password attempts outside rolled-back SQLite tx and triggers account & IP lockout', async () => {
    const fixture = createIdentityDbFixture();
    try {
      const invites = new UserInviteRepositoryAdapter(fixture.provider);
      const users = new UserRepositoryAdapter(fixture.provider);
      const memberships = new MembershipRepositoryAdapter(fixture.provider);
      const attempts = new LoginAttemptStoreAdapter(fixture.provider);
      const audit = new IdentityAuditAdapter(fixture.provider);
      const transactions = new IdentityTransactionStore(fixture.provider);
      const hasher = new PlainHasher();
      const accept = new AcceptUserInviteUseCase(
        invites,
        users,
        memberships,
        hasher,
        audit,
        transactions,
        { afterUserWrite: async () => {} } as never,
        attempts,
      );

      await users.insert({
        id: 'u-victim',
        login: 'victim',
        name: 'Victim',
        passwordHash: 'pw$right-pw',
        createdAt: NOW,
      });
      await invites.insert({
        id: 'inv-lockout',
        orgId: ORG_A,
        code: 'lockout-code',
        codeHash: await hashToken('lockout-code'),
        capabilities: ROLE_PRESETS.viewer,
        createdAt: NOW,
        expiresAt: EXPIRES,
        createdBy: 'u-owner',
      });

      const ip = '203.0.113.77';
      for (let i = 0; i < 5; i += 1) {
        await expect(
          accept.execute({
            code: 'lockout-code',
            login: 'victim',
            password: `wrong-${i}`,
            ip,
            now: NOW,
          }),
        ).rejects.toThrow(InvalidCredentialsException);
      }

      // Invite markUsed was rolled back, but login_attempts persisted outside the transaction.
      expect((await invites.findByCodeHash(await hashToken('lockout-code')))?.usedAt).toBeNull();
      expect(await attempts.listSince('victim', '2026-01-01T00:00:00.000Z')).toHaveLength(5);
      expect(await attempts.listSince(`ip:${ip}`, '2026-01-01T00:00:00.000Z')).toHaveLength(5);

      // 6th attempt is blocked BEFORE password verification even with the right password.
      await expect(
        accept.execute({
          code: 'lockout-code',
          login: 'victim',
          password: 'right-pw',
          ip,
          now: NOW,
        }),
      ).rejects.toThrow(AccountLockedException);

      // Accumulate IP failures across different logins up to 30 to trigger IP rate limit (429).
      for (let u = 0; u < 25; u += 1) {
        await attempts.record(`ip:${ip}`, NOW);
      }
      await expect(
        accept.execute({
          code: 'lockout-code',
          login: 'brand-new-user',
          password: 'any',
          ip,
          now: NOW,
        }),
      ).rejects.toThrow(LoginRateLimitedException);
    } finally {
      await fixture.dispose();
    }
  });
});
