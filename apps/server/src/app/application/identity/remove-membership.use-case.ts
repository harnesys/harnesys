import { EntityNotFoundException, ForbiddenException, Injectable, Logger } from '@harnesys/brix';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import { IdentityAudit } from '../../domain/identity/identity-audit.port.ts';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import { type Principal } from '../../domain/identity/principal.ts';
import { SessionStore } from '../../domain/identity/session-store.port.ts';
import { ActorDirectory } from '../actors/actor-directory.ts';
import { DepartmentMembershipService } from '../departments/department-membership.service.ts';
import { AssignmentService } from '../issues/assignment.service.ts';
import { ThreadDepartureService } from '../threads/thread-departure.service.ts';
import { identityAuditRow } from './identity-audit-row.ts';
import { assertOwnerRemains } from './last-owner.guard.ts';
import { membershipAuditActor } from './membership-audit-actor.ts';

export interface RemoveMembershipInput {
  principal?: Principal;
  actorAgentId?: string | null;
  orgId: string;
  userId: string;
  now?: string;
}

@Injectable()
export class RemoveMembershipUseCase {
  constructor(
    private readonly memberships: MembershipRepository,
    private readonly sessions: SessionStore,
    private readonly audit: IdentityAudit,
    private readonly actorDirectory: ActorDirectory,
    private readonly actorPort: ActorDirectoryPort,
    private readonly departments: DepartmentMembershipService,
    private readonly assignments: AssignmentService,
    private readonly threadDepartures: ThreadDepartureService,
    private readonly logger: Logger,
  ) {}

  async execute(input: RemoveMembershipInput): Promise<void> {
    if (
      input.principal !== undefined &&
      !authorize(input.principal, 'member.manage', { orgId: input.orgId })
    ) {
      throw new ForbiddenException('member.manage capability is required');
    }
    const membership = await this.memberships.findByUserAndOrg(input.userId, input.orgId);
    if (!membership) {
      throw new EntityNotFoundException(`Membership not found: ${input.userId}`);
    }
    const auditActor = membershipAuditActor(input);
    await assertOwnerRemains(this.memberships, {
      orgId: input.orgId,
      userId: input.userId,
      targetIsOwner: membership.capabilities.includes('org.delete'),
      nextHasOrgDelete: false,
    });
    const now = input.now ?? new Date().toISOString();
    await this.memberships.remove(input.userId, input.orgId);
    await this.sessions.revokeUserFamilies(input.userId, now, 'member_removed');
    await this.audit.append(
      identityAuditRow(now, {
        actorKind: auditActor.kind,
        actorId: auditActor.id,
        action: 'member_removed',
        result: 'ok',
        reason: input.userId,
      }),
    );
    await this.actorDirectory.afterUserRemoval(input.orgId, input.userId);
    const actor = await this.actorPort.findByRef(input.orgId, 'user', input.userId);
    if (actor !== null) {
      await this.assignments.departActor({ orgId: input.orgId, actorId: actor.id });
      await this.departments.removeActor(input.orgId, actor.id);
      try {
        await this.threadDepartures.departActor(input.orgId, actor.id);
      } catch (error) {
        this.logger.child('member-departure').warn(
          {
            orgId: input.orgId,
            actorId: actor.id,
            error: error instanceof Error ? error.message : String(error),
          },
          'thread membership departure cleanup failed',
        );
      }
    }
  }
}
