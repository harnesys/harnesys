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
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import { ActorDirectory } from '../actors/actor-directory.ts';
import { areKnownCapabilities } from './capability-filter.ts';
import { hashToken } from './hash-token.ts';
import { identityAuditRow } from './identity-audit-row.ts';
import { stripHostPromote } from './privilege-ceiling.ts';

export interface AcceptUserInviteInput {
  code: string;
  login: string;
  password: string;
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
  ) {}

  async execute(input: AcceptUserInviteInput): Promise<AcceptedUserInvite> {
    const now = input.now ?? new Date().toISOString();
    const outcome = await this.transactions.run(() => this.accept(input, now));
    if (outcome.kind === 'invalid') {
      throw new UserInviteInvalidException();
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
    const userId = await this.accountId(input, now);
    const existingMembership = await this.memberships.findByUserAndOrg(userId, invite.orgId);
    if (existingMembership !== null) {
      throw new ConflictException('User is already a member of this organization');
    }
    await this.memberships.upsert({
      userId,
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
    return { kind: 'accepted', userId, orgId: invite.orgId };
  }

  private async accountId(input: AcceptUserInviteInput, now: string): Promise<string> {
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
      return userId;
    }
    const verified = await this.hasher.verify(input.password, existing.passwordHash);
    if (!verified) {
      throw new InvalidCredentialsException();
    }
    return existing.id;
  }
}
