import { randomUUID } from 'node:crypto';
import { ConflictException, Injectable } from '@harnesys/brix';
import {
  InvalidCredentialsException,
  UserInviteInvalidException,
} from '../../domain/identity/identity.error.ts';
import { IdentityAudit } from '../../domain/identity/identity-audit.port.ts';
import { IdentityTransactionPort } from '../../domain/identity/identity-transaction.port.ts';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import { PasswordHasher } from '../../domain/identity/password-hasher.port.ts';
import { UserInviteStore } from '../../domain/identity/user-invite-repository.port.ts';
import { LoginAttemptStore, UserRepository } from '../../domain/identity/user-repository.port.ts';
import { ActorDirectory } from '../actors/actor-directory.ts';
import { areKnownCapabilities } from './capability-filter.ts';
import { hashToken } from './hash-token.ts';
import { identityAuditRow } from './identity-audit-row.ts';
import {
  accountLockException,
  IP_FAILURE_LIMIT,
  ipAttemptKey,
  sourceLimitException,
} from './login.use-case.ts';
import { stripHostPromote } from './privilege-ceiling.ts';

export interface AcceptUserInviteInput {
  code: string;
  login: string;
  password: string;
  ip?: string;
  now?: string;
}

export interface AcceptedUserInvite {
  userId: string;
  orgId: string;
}

interface AcceptedInviteOutcome {
  kind: 'accepted';
  userId: string;
  orgId: string;
  authenticatedExistingUser: boolean;
}

interface InvalidInviteOutcome {
  kind: 'invalid';
}

type AcceptInviteOutcome = AcceptedInviteOutcome | InvalidInviteOutcome;

@Injectable()
export class AcceptUserInviteUseCase {
  constructor(
    private readonly invites: UserInviteStore,
    private readonly users: UserRepository,
    private readonly memberships: MembershipRepository,
    private readonly hasher: PasswordHasher,
    private readonly audit: IdentityAudit,
    private readonly transactions: IdentityTransactionPort,
    private readonly actorDirectory: ActorDirectory,
    private readonly attempts: LoginAttemptStore,
  ) {}

  async execute(input: AcceptUserInviteInput): Promise<AcceptedUserInvite> {
    const now = input.now ?? new Date().toISOString();
    const nowMs = Date.parse(now);
    const ipKey = ipAttemptKey(input.ip);
    if (ipKey !== null) {
      const ipLocked = await sourceLimitException(this.attempts, ipKey, nowMs, IP_FAILURE_LIMIT);
      if (ipLocked) {
        await this.audit.append(
          identityAuditRow(now, {
            actorKind: 'anonymous',
            actorId: input.login,
            action: 'rate_limited',
            result: 'denied',
            reason: 'source failure limit',
          }),
        );
        throw ipLocked;
      }
    }
    const locked = await accountLockException(this.attempts, input.login, nowMs);
    if (locked) {
      await this.audit.append(
        identityAuditRow(now, {
          actorKind: 'anonymous',
          actorId: input.login,
          action: 'locked',
          result: 'denied',
          reason: 'account locked',
        }),
      );
      throw locked;
    }

    let outcome: AcceptInviteOutcome;
    try {
      outcome = await this.transactions.run(() => this.accept(input, now));
    } catch (error) {
      if (error instanceof InvalidCredentialsException) {
        // Persist failed password attempts outside the rolled-back transaction so lockout always applies.
        await this.attempts.record(input.login, now);
        if (ipKey !== null) {
          await this.attempts.record(ipKey, now);
        }
        await this.audit.append(
          identityAuditRow(now, {
            actorKind: 'anonymous',
            actorId: input.login,
            action: 'invite_auth_failed',
            result: 'denied',
            reason: null,
          }),
        );
      }
      throw error;
    }
    if (outcome.kind === 'invalid') {
      throw new UserInviteInvalidException();
    }
    if (outcome.authenticatedExistingUser) {
      await this.attempts.clear(input.login);
    }
    await this.actorDirectory.afterUserWrite(outcome.orgId, outcome.userId);
    return { userId: outcome.userId, orgId: outcome.orgId };
  }

  private async accept(input: AcceptUserInviteInput, now: string): Promise<AcceptInviteOutcome> {
    const invite = await this.invites.findByCodeHash(await hashToken(input.code));
    if (!invite || invite.usedAt !== null || Date.parse(invite.expiresAt) <= Date.parse(now)) {
      return { kind: 'invalid' };
    }
    const capabilities = stripHostPromote(invite.capabilities);
    if (!areKnownCapabilities(capabilities)) {
      return { kind: 'invalid' };
    }
    if (!(await this.invites.markUsed(invite.id, now))) {
      return { kind: 'invalid' };
    }
    const account = await this.accountId(input, now);
    const existingMembership = await this.memberships.findByUserAndOrg(
      account.userId,
      invite.orgId,
    );
    if (existingMembership !== null) {
      throw new ConflictException('User is already a member of this organization');
    }
    await this.memberships.upsert({
      userId: account.userId,
      orgId: invite.orgId,
      capabilities,
      updatedAt: now,
    });
    await this.audit.append(
      identityAuditRow(now, {
        actorKind: 'anonymous',
        actorId: input.login,
        action: 'invite_accepted',
        result: 'ok',
        reason: invite.id,
      }),
    );
    return {
      kind: 'accepted',
      userId: account.userId,
      orgId: invite.orgId,
      authenticatedExistingUser: account.authenticatedExistingUser,
    };
  }

  private async accountId(
    input: AcceptUserInviteInput,
    now: string,
  ): Promise<{ userId: string; authenticatedExistingUser: boolean }> {
    const existing = await this.users.findByLogin(input.login);
    if (!existing) {
      const userId = randomUUID();
      await this.users.insert({
        id: userId,
        login: input.login,
        name: input.login,
        passwordHash: await this.hasher.hash(input.password),
        createdAt: now,
      });
      return { userId, authenticatedExistingUser: false };
    }
    const verified = await this.hasher.verify(input.password, existing.passwordHash);
    if (!verified) {
      throw new InvalidCredentialsException();
    }
    return { userId: existing.id, authenticatedExistingUser: true };
  }
}
