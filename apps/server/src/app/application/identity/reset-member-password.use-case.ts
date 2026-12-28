import { EntityNotFoundException, ForbiddenException, Injectable } from '@harnesys/brix';
import { authorize } from '../../domain/identity/authorize.ts';
import { IdentityAudit } from '../../domain/identity/identity-audit.port.ts';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import { PasswordHasher } from '../../domain/identity/password-hasher.port.ts';
import { type Principal } from '../../domain/identity/principal.ts';
import { SessionStore } from '../../domain/identity/session-store.port.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import { identityAuditRow } from './identity-audit-row.ts';
import { generateOneTimePassword } from './one-time-password.ts';
import { assertCanManageTargetCapabilities } from './privilege-ceiling.ts';

export interface ResetMemberPasswordInput {
  principal: Principal;
  orgId: string;
  userId: string;
  now?: string;
}

export interface ResetMemberPasswordResult {
  userId: string;
  temporaryPassword: string;
}

@Injectable()
export class ResetMemberPasswordUseCase {
  constructor(
    private readonly memberships: MembershipRepository,
    private readonly users: UserRepository,
    private readonly sessions: SessionStore,
    private readonly hasher: PasswordHasher,
    private readonly audit: IdentityAudit,
  ) {}

  async execute(input: ResetMemberPasswordInput): Promise<ResetMemberPasswordResult> {
    if (!authorize(input.principal, 'member.manage', { orgId: input.orgId })) {
      throw new ForbiddenException('member.manage capability is required');
    }
    const membership = await this.memberships.findByUserAndOrg(input.userId, input.orgId);
    if (!membership) {
      throw new EntityNotFoundException(`Membership not found: ${input.userId}`);
    }
    const user = await this.users.findById(input.userId);
    if (!user) {
      throw new EntityNotFoundException(`User not found: ${input.userId}`);
    }
    if (input.principal.kind === 'user') {
      if (user.isHostAdmin === true && input.principal.isHostAdmin !== true) {
        throw new ForbiddenException('Only a host admin can reset the password of a host admin');
      }
      const userMemberships = await this.memberships.listByUser(input.userId);
      const orgIds = new Set(userMemberships.map((row) => row.orgId));
      if (orgIds.size > 1 && input.principal.isHostAdmin !== true) {
        throw new ForbiddenException(
          'Only a host admin can reset the password of a member belonging to multiple organizations',
        );
      }
      assertCanManageTargetCapabilities(input.principal, membership.capabilities);
    }
    const now = input.now ?? new Date().toISOString();
    const temporaryPassword = generateOneTimePassword();
    await this.users.updatePasswordHash(
      input.userId,
      await this.hasher.hash(temporaryPassword),
      now,
    );
    await this.sessions.revokeUserFamilies(input.userId, now, 'password_reset');
    await this.audit.append(
      identityAuditRow(now, {
        actorKind: input.principal.kind,
        actorId: input.principal.kind === 'user' ? input.principal.userId : input.principal.nodeId,
        action: 'member_password_reset',
        result: 'ok',
        reason: input.userId,
      }),
    );
    return { userId: input.userId, temporaryPassword };
  }
}
