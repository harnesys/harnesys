import {
  BusinessRuleException,
  EntityNotFoundException,
  ForbiddenException,
  Injectable,
  Logger,
} from '@harnesys/brix';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import { IdentityAudit } from '../../domain/identity/identity-audit.port.ts';
import { IdentityTransactionPort } from '../../domain/identity/identity-transaction.port.ts';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import { type Principal } from '../../domain/identity/principal.ts';
import { SessionStore } from '../../domain/identity/session-store.port.ts';
import { NotificationDeliveryQueuePort } from '../../domain/notifications/notification-delivery-queue.port.ts';
import { NotificationPreferenceStorePort } from '../../domain/notifications/notification-preference-store.port.ts';
import { PushSubscriptionStorePort } from '../../domain/notifications/push-subscription-store.port.ts';
import { ActorDirectory } from '../actors/actor-directory.ts';
import { DepartmentMembershipService } from '../departments/department-membership.service.ts';
import { AssignmentService } from '../issues/assignment.service.ts';
import { ThreadDepartureService } from '../threads/thread-departure.service.ts';
import { identityAuditRow } from './identity-audit-row.ts';
import { assertOwnerRemains, ORG_OWNER_ADVISORY_LOCK_NAMESPACE } from './last-owner.guard.ts';
import {
  type DepartureImpact,
  MemberDepartureImpactUseCase,
} from './member-departure-impact.use-case.ts';
import { membershipAuditActor } from './membership-audit-actor.ts';
import { assertCanManageTargetCapabilities } from './privilege-ceiling.ts';

export interface RemoveMembershipInput {
  principal?: Principal;
  actorAgentId?: string | null;
  orgId: string;
  userId: string;
  now?: string;
  acknowledge?: boolean;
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
    private readonly departureImpact: MemberDepartureImpactUseCase,
    private readonly pushSubscriptions: PushSubscriptionStorePort,
    private readonly notificationPreferences: NotificationPreferenceStorePort,
    private readonly notificationQueue: NotificationDeliveryQueuePort,
    private readonly logger: Logger,
    private readonly transactions?: IdentityTransactionPort,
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
    assertCanManageTargetCapabilities(input.principal, membership.capabilities);
    const auditActor = membershipAuditActor(input);
    await assertOwnerRemains(this.memberships, {
      orgId: input.orgId,
      userId: input.userId,
      targetIsOwner: membership.capabilities.includes('org.delete'),
      nextHasOrgDelete: false,
    });
    // Org-DB departure impact check runs strictly before entering the identity
    // transaction so org queries never nest inside an identity transaction.
    await this.assertAcknowledged(input);
    const now = input.now ?? new Date().toISOString();
    const runRemoval = async (): Promise<void> => {
      const current = await this.memberships.findByUserAndOrg(input.userId, input.orgId);
      if (!current) {
        throw new EntityNotFoundException(`Membership not found: ${input.userId}`);
      }
      assertCanManageTargetCapabilities(input.principal, current.capabilities);
      await assertOwnerRemains(this.memberships, {
        orgId: input.orgId,
        userId: input.userId,
        targetIsOwner: current.capabilities.includes('org.delete'),
        nextHasOrgDelete: false,
      });
      await this.memberships.remove(input.userId, input.orgId);
      // Sessions are machine-wide (one login covers every org), so revoking them here
      // would eject the person from unrelated orgs. Org access dies with the
      // membership row: SessionGuard re-checks it on every request. Revocation is
      // required only when no other membership keeps the account usable.
      const remaining = await this.memberships.listByUser(input.userId);
      if (remaining.length === 0) {
        await this.sessions.revokeUserFamilies(input.userId, now, 'member_removed');
      }
      await this.audit.append(
        identityAuditRow(now, {
          actorKind: auditActor.kind,
          actorId: auditActor.id,
          action: 'member_removed',
          result: 'ok',
          reason: input.userId,
        }),
      );
    };
    if (this.transactions !== undefined) {
      await this.transactions.run(runRemoval, {
        advisoryLock: { namespace: ORG_OWNER_ADVISORY_LOCK_NAMESPACE, key: input.orgId },
      });
    } else {
      await runRemoval();
    }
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
      await this.pushSubscriptions.deleteByActor(input.orgId, actor.id);
      await this.notificationPreferences.deleteByActor(input.orgId, actor.id);
      await this.notificationQueue.deleteByActor(input.orgId, actor.id);
    }
  }

  private async assertAcknowledged(input: RemoveMembershipInput): Promise<void> {
    if (input.acknowledge === true) {
      return;
    }
    const impact = await this.departureImpact.compute(input.orgId, input.userId);
    const notes = impactNotes(impact);
    if (input.principal?.kind === 'user' && input.principal.userId === input.userId) {
      notes.unshift('You are removing your own access to this organization.');
    }
    if (notes.length === 0) {
      return;
    }
    throw departureAcknowledgedRequired(notes, impact);
  }
}

function impactNotes(impact: DepartureImpact): string[] {
  const notes: string[] = [];
  if (impact.units.length > 0) {
    const leads = impact.units.filter((unit) => unit.role === 'lead');
    notes.push(
      `unit memberships end: ${impact.units.map((unit) => unit.name).join(', ')}` +
        (leads.length > 0
          ? ` (lead of ${leads.map((unit) => unit.name).join(', ')}; a deputy is promoted automatically)`
          : ''),
    );
  }
  if (impact.openAssignments > 0) {
    notes.push(`${impact.openAssignments} open cards become unassigned`);
  }
  if (impact.ownedAgents.length > 0) {
    notes.push(
      `${impact.ownedAgents.length} agents keep a departed owner (ownership is not transferred): ${impact.ownedAgents
        .map((agent) => agent.name)
        .join(', ')}`,
    );
  }
  if (impact.chatThreads > 0) {
    notes.push(
      `removed from ${impact.chatThreads} chats` +
        (impact.ownedChatThreads > 0
          ? `; owner is promoted in ${impact.ownedChatThreads} of them`
          : ''),
    );
  }
  if (impact.escalationSteps.length > 0) {
    notes.push(
      `${impact.escalationSteps.length} escalation steps still target this person and fail when they fire`,
    );
  }
  return notes;
}

function departureAcknowledgedRequired(
  notes: string[],
  impact: DepartureImpact,
): BusinessRuleException {
  return new BusinessRuleException(
    `Removing this member has consequences: ${notes.join('; ')}. Repeat with acknowledge=true to proceed.`,
    { impact },
  );
}
