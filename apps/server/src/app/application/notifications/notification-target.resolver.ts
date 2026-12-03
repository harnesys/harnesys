import { Injectable } from '@harnesys/brix';
import type { NotificationTarget } from '@harnesys/contracts';
import { NotificationTargetSchema } from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { DepartmentMemberRecord } from '../../domain/department/department.ts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import { orgRoleCapability } from '../../domain/identity/org-role-capability.ts';
import { NotificationTargetUnresolved } from '../../domain/notifications/notification.error.ts';
import { ActorDirectory } from '../actors/actor-directory.ts';

export interface NotificationTargetResolution {
  actorIds: string[];
  orgNotice: boolean;
}

const ACCEPTED_TARGETS =
  '{} for an org notice, {actorId}, {departmentId, targetKind: "department-lead" | "department-members"}, or {targetKind: "org-role", role: "owner" | "admin"}';

export const NOTIFICATION_TARGET_SUMMARY = `notification target rejected: use ${ACCEPTED_TARGETS}`;

@Injectable()
export class NotificationTargetResolver {
  constructor(
    private readonly actors: ActorDirectoryPort,
    private readonly actorDirectory: ActorDirectory,
    private readonly departments: DepartmentRegistryPort,
    private readonly memberships: DepartmentMembershipPort,
    private readonly orgMemberships: MembershipRepository,
  ) {}

  async resolve(orgId: string, target: unknown): Promise<NotificationTargetResolution> {
    const parsed = NotificationTargetSchema.safeParse(target);
    if (!parsed.success) {
      throw new NotificationTargetUnresolved(NOTIFICATION_TARGET_SUMMARY, {
        issues: parsed.error.issues,
      });
    }
    return await this.resolveParsed(orgId, parsed.data);
  }

  private async resolveParsed(
    orgId: string,
    target: NotificationTarget,
  ): Promise<NotificationTargetResolution> {
    if ('targetKind' in target && target.targetKind === 'org-role') {
      return {
        actorIds: await this.resolveOrgRole(orgId, target.role),
        orgNotice: false,
      };
    }
    if ('actorId' in target) {
      return { actorIds: [await this.resolveActor(orgId, target.actorId)], orgNotice: false };
    }
    if ('departmentId' in target) {
      const actorIds =
        target.targetKind === 'department-lead'
          ? await this.resolveDepartmentLead(orgId, target.departmentId)
          : await this.resolveDepartmentMembers(orgId, target.departmentId);
      return { actorIds, orgNotice: false };
    }
    return { actorIds: [], orgNotice: true };
  }

  private async resolveActor(orgId: string, actorId: string): Promise<string> {
    const actor = await this.actors.findById(orgId, actorId);
    if (actor === null) {
      throw new NotificationTargetUnresolved(
        `notification target actor not found: ${actorId}; update the automation target and pick an active teammate`,
        { actorId },
      );
    }
    if (actor.status !== 'active') {
      throw new NotificationTargetUnresolved(
        `notification target actor ${actor.displayName} is ${actor.status}; update the automation target and pick an active teammate`,
        { actorId, status: actor.status },
      );
    }
    return actor.id;
  }

  private async resolveDepartmentLead(orgId: string, departmentId: string): Promise<string[]> {
    const department = await this.departments.findById(orgId, departmentId);
    if (department === undefined) {
      throw new NotificationTargetUnresolved(
        `notification target unit not found: ${departmentId}; update the automation target and pick an existing unit`,
        { departmentId },
      );
    }
    const members = await this.memberships.listByDepartment(orgId, departmentId);
    const lead = members.find((member) => member.role === 'lead');
    const leadActor = lead === undefined ? null : await this.actors.findById(orgId, lead.actorId);
    if (isActiveUser(leadActor)) {
      return [leadActor.id];
    }
    const deputies = sortedDeputies(members);
    for (const deputy of deputies) {
      const actor = await this.actors.findById(orgId, deputy.actorId);
      if (isActiveUser(actor)) {
        return [actor.id];
      }
    }
    throw new NotificationTargetUnresolved(
      `unit ${department.name} has no active person lead or deputy; set one in Settings → Organization → Structure or target the unit members instead`,
      { departmentId, leadActorId: lead?.actorId ?? null },
    );
  }

  private async resolveDepartmentMembers(orgId: string, departmentId: string): Promise<string[]> {
    const department = await this.departments.findById(orgId, departmentId);
    if (department === undefined) {
      throw new NotificationTargetUnresolved(
        `notification target unit not found: ${departmentId}; update the automation target and pick an existing unit`,
        { departmentId },
      );
    }
    const members = await this.memberships.listByDepartment(orgId, departmentId);
    const actorIds: string[] = [];
    for (const member of members) {
      const actor = await this.actors.findById(orgId, member.actorId);
      if (isActiveUser(actor) && !actorIds.includes(actor.id)) {
        actorIds.push(actor.id);
      }
    }
    if (actorIds.length === 0) {
      throw new NotificationTargetUnresolved(
        `unit ${department.name} has no active people; add members in Settings → Organization → Structure or pick another target`,
        { departmentId },
      );
    }
    return actorIds;
  }

  private async resolveOrgRole(orgId: string, role: 'owner' | 'admin'): Promise<string[]> {
    const capability = orgRoleCapability(role);
    const memberships = await this.orgMemberships.listByOrg(orgId);
    const actorIds: string[] = [];
    for (const membership of memberships) {
      if (!membership.capabilities.includes(capability)) {
        continue;
      }
      const actor = await this.actorDirectory.ensureUserActor(orgId, membership.userId);
      if (isActiveUser(actor) && !actorIds.includes(actor.id)) {
        actorIds.push(actor.id);
      }
    }
    if (actorIds.length === 0) {
      throw new NotificationTargetUnresolved(
        `no active org ${role} can receive inbox notifications; grant the role in Settings → Members or pick another target`,
        { role, capability },
      );
    }
    return actorIds;
  }
}

function isActiveUser(actor: ActorRecord | null): actor is ActorRecord {
  return actor !== null && actor.kind === 'user' && actor.status === 'active';
}

function sortedDeputies(members: readonly DepartmentMemberRecord[]): DepartmentMemberRecord[] {
  return members
    .filter((member) => member.role === 'deputy')
    .sort(
      (left, right) =>
        left.joinedAt.localeCompare(right.joinedAt) || left.actorId.localeCompare(right.actorId),
    );
}
