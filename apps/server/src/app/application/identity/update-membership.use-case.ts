import {
  EntityNotFoundException,
  ForbiddenException,
  Injectable,
  ValidationException,
} from '@harnesys/brix';
import { authorize } from '../../domain/identity/authorize.ts';
import { IdentityAudit } from '../../domain/identity/identity-audit.port.ts';
import {
  type MembershipRecord,
  MembershipRepository,
} from '../../domain/identity/membership-repository.port.ts';
import { type Principal } from '../../domain/identity/principal.ts';
import { ActorDirectory } from '../actors/actor-directory.ts';
import { areKnownCapabilities } from './capability-filter.ts';
import { identityAuditRow } from './identity-audit-row.ts';
import { assertOwnerRemains } from './last-owner.guard.ts';
import { membershipAuditActor } from './membership-audit-actor.ts';
import {
  assertCanManageTargetCapabilities,
  assertGrantableCapabilities,
} from './privilege-ceiling.ts';

export interface UpdateMembershipInput {
  principal?: Principal;
  actorAgentId?: string | null;
  orgId: string;
  userId: string;
  capabilities: string[];
  now?: string;
}

@Injectable()
export class UpdateMembershipUseCase {
  constructor(
    private readonly memberships: MembershipRepository,
    private readonly audit: IdentityAudit,
    private readonly actorDirectory: ActorDirectory,
  ) {}

  async execute(input: UpdateMembershipInput): Promise<MembershipRecord> {
    if (
      input.principal !== undefined &&
      !authorize(input.principal, 'member.manage', { orgId: input.orgId })
    ) {
      throw new ForbiddenException('member.manage capability is required');
    }
    if (!areKnownCapabilities(input.capabilities)) {
      throw new ValidationException('capabilities must be non-empty known capability strings');
    }
    assertGrantableCapabilities(input.capabilities, input.principal);
    const membership = await this.memberships.findByUserAndOrg(input.userId, input.orgId);
    if (!membership) {
      throw new EntityNotFoundException(`Membership not found: ${input.userId}`);
    }
    assertCanManageTargetCapabilities(input.principal, membership.capabilities);
    const actor = membershipAuditActor(input);
    await assertOwnerRemains(this.memberships, {
      orgId: input.orgId,
      userId: input.userId,
      targetIsOwner: membership.capabilities.includes('org.delete'),
      nextHasOrgDelete: input.capabilities.includes('org.delete'),
    });
    const now = input.now ?? new Date().toISOString();
    await this.memberships.upsert({
      userId: input.userId,
      orgId: input.orgId,
      capabilities: input.capabilities,
      updatedAt: now,
    });
    await this.audit.append(
      identityAuditRow(now, {
        actorKind: actor.kind,
        actorId: actor.id,
        action: 'member_updated',
        result: 'ok',
        reason: input.userId,
      }),
    );
    await this.actorDirectory.afterUserWrite(input.orgId, input.userId);
    return {
      userId: input.userId,
      orgId: input.orgId,
      capabilities: input.capabilities,
      updatedAt: now,
    };
  }
}
