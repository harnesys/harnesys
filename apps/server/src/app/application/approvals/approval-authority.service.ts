import { Injectable } from '@harnesys/brix';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { ApprovalForbidden } from '../../domain/approval/approval.error.ts';
import type { ActingActor, ApprovalRecord } from '../../domain/approval/approval.ts';
import { ApprovalAuthorityPort } from '../../domain/approval/approval-authority.port.ts';
import {
  type ApprovalEligibilitySnapshot,
  canDecideIn,
  eligibleActorIdsOf,
} from '../../domain/approval/approval-eligibility.ts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';

@Injectable()
export class ApprovalAuthorityService extends ApprovalAuthorityPort {
  constructor(
    private readonly actors: ActorDirectoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly departments: DepartmentRegistryPort,
    private readonly departmentMembers: DepartmentMembershipPort,
    private readonly orgMemberships: MembershipRepository,
  ) {
    super();
  }

  async snapshot(orgId: string): Promise<ApprovalEligibilitySnapshot> {
    const [actors, agents, departments, departmentMembers, orgMemberships] = await Promise.all([
      this.actors.listAll(orgId),
      this.agents.list(orgId),
      this.departments.list(orgId),
      this.departmentMembers.listByOrg(orgId),
      this.orgMemberships.listByOrg(orgId),
    ]);
    const actorById = new Map(actors.map((actor) => [actor.id, actor] as const));
    const agentActorIdByAgentId = new Map<string, string>();
    const userActorIdByUserId = new Map<string, string>();
    for (const actor of actors) {
      if (actor.kind === 'agent') {
        agentActorIdByAgentId.set(actor.refId, actor.id);
      } else {
        userActorIdByUserId.set(actor.refId, actor.id);
      }
    }
    const orgUpdateActorIds = new Set<string>();
    const deskWriteActorIds = new Set<string>();
    for (const membership of orgMemberships) {
      const actorId = userActorIdByUserId.get(membership.userId);
      const actor = actorId === undefined ? undefined : actorById.get(actorId);
      if (actor === undefined || actor.kind !== 'user' || actor.status !== 'active') {
        continue;
      }
      if (membership.capabilities.includes('org.update')) {
        orgUpdateActorIds.add(actor.id);
      }
      if (membership.capabilities.includes('desk.write')) {
        deskWriteActorIds.add(actor.id);
      }
    }
    return {
      actors,
      actorById,
      agents: new Map(agents.map((agent) => [agent.id, agent] as const)),
      departments,
      departmentMembers,
      agentActorIdByAgentId,
      userActorIdByUserId,
      orgUpdateActorIds,
      deskWriteActorIds,
    };
  }

  async canDecide(orgId: string, actor: ActorRecord, approval: ApprovalRecord): Promise<boolean> {
    return canDecideIn(await this.snapshot(orgId), actor, approval);
  }

  canDecideWith(
    snapshot: ApprovalEligibilitySnapshot,
    actor: ActorRecord,
    approval: ApprovalRecord,
  ): boolean {
    return canDecideIn(snapshot, actor, approval);
  }

  async eligibleActorIds(orgId: string, approval: ApprovalRecord): Promise<string[]> {
    return eligibleActorIdsOf(await this.snapshot(orgId), approval);
  }

  eligibleActorIdsWith(snapshot: ApprovalEligibilitySnapshot, approval: ApprovalRecord): string[] {
    return eligibleActorIdsOf(snapshot, approval);
  }

  async actorOf(orgId: string, acting: ActingActor): Promise<ActorRecord | null> {
    return await this.actors.findByRef(orgId, acting.kind, acting.refId);
  }

  async requireDecisionActor(
    orgId: string,
    acting: ActingActor,
    approval: ApprovalRecord,
  ): Promise<ActorRecord> {
    const actor = await this.actorOf(orgId, acting);
    if (actor === null) {
      throw new ApprovalForbidden(
        `No actor record exists for ${acting.kind} ${acting.refId}; ask an org owner to reconcile the actor directory`,
        { approvalId: approval.id, actorKind: acting.kind, refId: acting.refId },
      );
    }
    if (actor.kind !== 'user') {
      throw new ApprovalForbidden('Agents cannot decide approvals; a person must decide', {
        approvalId: approval.id,
        actorId: actor.id,
      });
    }
    if (actor.status !== 'active') {
      throw new ApprovalForbidden(
        `${actor.displayName} is ${actor.status} and cannot decide approvals; ask an active org owner or unit lead`,
        { approvalId: approval.id, actorId: actor.id, status: actor.status },
      );
    }
    if (!(await this.canDecide(orgId, actor, approval))) {
      throw new ApprovalForbidden(
        `${actor.displayName} cannot decide this approval. Allowed: the approval target, the agent owner, an accountable lead or deputy in the agent's unit chain, or an org.update holder`,
        { approvalId: approval.id, actorId: actor.id, targetActorId: approval.targetActorId },
      );
    }
    return actor;
  }
}
