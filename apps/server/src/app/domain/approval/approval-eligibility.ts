import type { ActorRecord } from '../actor/actor.ts';
import type { AgentRecord } from '../agent/agent.ts';
import type { DepartmentMemberRecord, DepartmentRecord } from '../department/department.ts';
import { type DepartmentChain, resolveDepartmentChain } from '../department/department-chain.ts';
import type { ApprovalRecord } from './approval.ts';

export interface ApprovalEligibilitySnapshot {
  actors: readonly ActorRecord[];
  actorById: Map<string, ActorRecord>;
  agents: Map<string, AgentRecord>;
  departments: readonly DepartmentRecord[];
  departmentMembers: readonly DepartmentMemberRecord[];
  agentActorIdByAgentId: Map<string, string>;
  userActorIdByUserId: Map<string, string>;
  orgUpdateActorIds: Set<string>;
  deskWriteActorIds: Set<string>;
}

export function agentChainOf(
  snapshot: ApprovalEligibilitySnapshot,
  agentId: string,
): DepartmentChain | null {
  const agentActorId = snapshot.agentActorIdByAgentId.get(agentId);
  if (agentActorId === undefined) {
    return null;
  }
  const primary = snapshot.departmentMembers.find(
    (member) => member.actorId === agentActorId && member.isPrimary,
  );
  if (primary === undefined) {
    return null;
  }
  return resolveDepartmentChain({
    departments: snapshot.departments,
    memberships: snapshot.departmentMembers,
    actors: snapshot.actors,
    startDepartmentId: primary.departmentId,
    mode: 'accountable',
  });
}

export function chainActorIds(chain: DepartmentChain | null): string[] {
  if (chain === null) {
    return [];
  }
  const ids = new Set<string>();
  for (const step of chain.steps) {
    if (isActivePerson(step.lead)) {
      ids.add(step.lead.id);
    }
    if (isActivePerson(step.deputy)) {
      ids.add(step.deputy.id);
    }
  }
  return [...ids];
}

export function eligibleActorIdsOf(
  snapshot: ApprovalEligibilitySnapshot,
  approval: ApprovalRecord,
): string[] {
  const ids = new Set<string>();
  if (approval.targetActorId === null) {
    for (const actorId of snapshot.deskWriteActorIds) {
      ids.add(actorId);
    }
    for (const actorId of snapshot.orgUpdateActorIds) {
      ids.add(actorId);
    }
    return [...ids];
  }
  const target = snapshot.actorById.get(approval.targetActorId);
  if (isActivePerson(target)) {
    ids.add(target.id);
  }
  const owner = ownerOf(snapshot, approval.agentId);
  if (isActivePerson(owner)) {
    ids.add(owner.id);
  }
  for (const actorId of chainActorIds(agentChainOf(snapshot, approval.agentId))) {
    ids.add(actorId);
  }
  for (const actorId of snapshot.orgUpdateActorIds) {
    ids.add(actorId);
  }
  return [...ids];
}

export function canDecideIn(
  snapshot: ApprovalEligibilitySnapshot,
  actor: ActorRecord,
  approval: ApprovalRecord,
): boolean {
  if (!isActivePerson(actor)) {
    return false;
  }
  return eligibleActorIdsOf(snapshot, approval).includes(actor.id);
}

export function ownerOf(
  snapshot: ApprovalEligibilitySnapshot,
  agentId: string,
): ActorRecord | null {
  const ownerActorId = snapshot.agents.get(agentId)?.ownerActorId;
  if (ownerActorId === undefined || ownerActorId === null) {
    return null;
  }
  return snapshot.actorById.get(ownerActorId) ?? null;
}

export function isActivePerson(actor: ActorRecord | null | undefined): actor is ActorRecord {
  return (
    actor !== null && actor !== undefined && actor.kind === 'user' && actor.status === 'active'
  );
}
