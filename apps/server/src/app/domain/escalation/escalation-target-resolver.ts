import type { EscalationTarget } from '@harnesys/contracts';
import type { ActorRecord } from '../actor/actor.ts';
import type { AgentRecord } from '../agent/agent.ts';
import type { DepartmentMemberRecord, DepartmentRecord } from '../department/department.ts';
import { resolveDepartmentChain } from '../department/department-chain.ts';
import type { EscalationSubjectCandidate } from './escalation.ts';

export interface EscalationDirectorySnapshot {
  actors: readonly ActorRecord[];
  departments: readonly DepartmentRecord[];
  memberships: readonly DepartmentMemberRecord[];
  agents: readonly AgentRecord[];
  orgRoleActorIds: {
    owner: readonly string[];
    admin: readonly string[];
  };
}

export interface EscalationTargetResolution {
  actors: ActorRecord[];
  reason: string | null;
}

export function resolveEscalationTargets(input: {
  snapshot: EscalationDirectorySnapshot;
  target: EscalationTarget;
  subject: EscalationSubjectCandidate;
  mode: 'accountable' | 'any';
}): EscalationTargetResolution {
  switch (input.target.kind) {
    case 'subject-lead':
      return resolveSubjectLead(input);
    case 'assignee':
      return resolveAssignee(input);
    case 'assignee-department-lead':
      return resolveAssigneeLead(input);
    case 'department-lead':
      return resolveDepartmentLead(input, input.target.departmentId);
    case 'lead-chain':
      return resolveLeadChain({
        snapshot: input.snapshot,
        subject: input.subject,
        target: input.target,
      });
    case 'org-role':
      return resolveOrgRole(input, input.target.role);
    case 'department-members':
      return resolveDepartmentMembers(input, input.target.departmentId);
    case 'actor':
      return resolveActor(input, input.target.actorId);
  }
}

function resolveSubjectLead(input: {
  snapshot: EscalationDirectorySnapshot;
  subject: EscalationSubjectCandidate;
  mode: 'accountable' | 'any';
}): EscalationTargetResolution {
  const unitId = input.subject.owningDepartmentId;
  if (unitId === null) {
    return {
      actors: [],
      reason:
        'Subject has no owning unit; set the board unit or the assignee primary unit, or target an org role',
    };
  }
  const lead = resolveUnitLead(input.snapshot, unitId, input.mode);
  if (lead === null) {
    return {
      actors: [],
      reason: `Unit ${unitId} and its parents have no active ${modeLabel(input.mode)}; set a lead in Structure`,
    };
  }
  return { actors: [lead], reason: null };
}

function resolveAssignee(input: {
  snapshot: EscalationDirectorySnapshot;
  subject: EscalationSubjectCandidate;
}): EscalationTargetResolution {
  if (input.subject.subjectKind === 'approval') {
    return { actors: [], reason: 'Approvals have no assignee; target a unit lead or org role' };
  }
  const assigneeId = input.subject.assigneeActorId;
  if (assigneeId === null) {
    return { actors: [], reason: 'Issue has no assignee; assign it first or target a unit lead' };
  }
  const assignee = actorById(input.snapshot, assigneeId);
  if (assignee === null || assignee.status !== 'active') {
    return { actors: [], reason: `Assignee ${assigneeId} is not active; pick another target` };
  }
  if (assignee.kind === 'user') {
    return { actors: [assignee], reason: null };
  }
  const agent = agentOf(input.snapshot, assignee.refId);
  const owner =
    agent?.ownerActorId === null || agent?.ownerActorId === undefined
      ? null
      : actorById(input.snapshot, agent.ownerActorId);
  if (owner !== null && isActiveUser(owner)) {
    return { actors: [owner], reason: null };
  }
  return {
    actors: [],
    reason: `Assignee ${assignee.displayName} is an agent without an active owner; run org_agent_owner_set (agentId: ${agent?.id ?? assignee.refId}) with an active person ownerActorId, or target the unit lead`,
  };
}

function resolveAssigneeLead(input: {
  snapshot: EscalationDirectorySnapshot;
  subject: EscalationSubjectCandidate;
  mode: 'accountable' | 'any';
}): EscalationTargetResolution {
  if (input.subject.subjectKind === 'approval') {
    return {
      actors: [],
      reason: 'Approvals have no assignee; target a unit lead or org role',
    };
  }
  const assigneeId = input.subject.assigneeActorId;
  if (assigneeId === null) {
    return { actors: [], reason: 'Issue has no assignee; assign it first or target a unit lead' };
  }
  const primary = input.snapshot.memberships.find(
    (member) => member.actorId === assigneeId && member.isPrimary,
  );
  if (primary === undefined) {
    return {
      actors: [],
      reason: `Assignee ${assigneeId} has no primary unit; set one in Structure or target a unit lead`,
    };
  }
  return resolveDepartmentLead(input, primary.departmentId);
}

function resolveDepartmentLead(
  input: {
    snapshot: EscalationDirectorySnapshot;
    mode: 'accountable' | 'any';
  },
  departmentId: string,
): EscalationTargetResolution {
  const department = departmentById(input.snapshot, departmentId);
  if (department === null) {
    return { actors: [], reason: `Unit not found: ${departmentId}; pick an existing unit` };
  }
  const lead = resolveUnitLead(input.snapshot, departmentId, input.mode);
  if (lead === null) {
    return {
      actors: [],
      reason: `Unit ${department.name} and its parents have no active ${modeLabel(input.mode)}; set a lead in Structure`,
    };
  }
  return { actors: [lead], reason: null };
}

function resolveLeadChain(input: {
  snapshot: EscalationDirectorySnapshot;
  subject: EscalationSubjectCandidate;
  target: Extract<EscalationTarget, { kind: 'lead-chain' }>;
}): EscalationTargetResolution {
  const startUnitId = input.target.departmentId ?? input.subject.owningDepartmentId;
  if (startUnitId === null || startUnitId === undefined) {
    return {
      actors: [],
      reason:
        'Lead chain has no start unit; set the policy unit, the board unit or the subject owner unit',
    };
  }
  if (departmentById(input.snapshot, startUnitId) === null) {
    return { actors: [], reason: `Unit not found: ${startUnitId}; pick an existing unit` };
  }
  const chain = resolveDepartmentChain({
    departments: input.snapshot.departments,
    memberships: input.snapshot.memberships,
    actors: input.snapshot.actors,
    startDepartmentId: startUnitId,
    mode: 'accountable',
  });
  const actors: ActorRecord[] = [];
  for (const step of chain.steps) {
    const lead = firstActiveUser(step.lead, step.deputy);
    if (lead !== null && !actors.some((actor) => actor.id === lead.id)) {
      actors.push(lead);
    }
  }
  return actors.length === 0
    ? {
        actors: [],
        reason: `Unit ${startUnitId} and its parents have no active person lead or deputy; set one in Structure`,
      }
    : { actors, reason: null };
}

function resolveOrgRole(
  input: { snapshot: EscalationDirectorySnapshot },
  role: 'owner' | 'admin',
): EscalationTargetResolution {
  const ids = input.snapshot.orgRoleActorIds[role];
  const actors = ids
    .map((id) => actorById(input.snapshot, id))
    .filter((actor): actor is ActorRecord => actor !== null && isActiveUser(actor))
    .sort(
      (left, right) =>
        left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id),
    );
  if (actors.length === 0) {
    return {
      actors: [],
      reason: `No active org ${role} can receive this escalation; grant the role in Settings → Members`,
    };
  }
  return { actors, reason: null };
}

function resolveDepartmentMembers(
  input: { snapshot: EscalationDirectorySnapshot },
  departmentId: string,
): EscalationTargetResolution {
  const department = departmentById(input.snapshot, departmentId);
  if (department === null) {
    return { actors: [], reason: `Unit not found: ${departmentId}; pick an existing unit` };
  }
  const memberships = input.snapshot.memberships
    .filter((member) => member.departmentId === departmentId)
    .sort(
      (left, right) =>
        left.joinedAt.localeCompare(right.joinedAt) || left.actorId.localeCompare(right.actorId),
    );
  const actors: ActorRecord[] = [];
  for (const membership of memberships) {
    const actor = actorById(input.snapshot, membership.actorId);
    if (actor !== null && isActiveUser(actor) && !actors.some((row) => row.id === actor.id)) {
      actors.push(actor);
    }
  }
  return actors.length === 0
    ? {
        actors: [],
        reason: `Unit ${department.name} has no active people; add members in Structure or pick another target`,
      }
    : { actors, reason: null };
}

function resolveActor(
  input: { snapshot: EscalationDirectorySnapshot },
  actorId: string,
): EscalationTargetResolution {
  const actor = actorById(input.snapshot, actorId);
  if (actor === null) {
    return { actors: [], reason: `Actor not found: ${actorId}; pick an active teammate` };
  }
  if (actor.status !== 'active') {
    return {
      actors: [],
      reason: `Actor ${actor.displayName} is ${actor.status}; pick an active teammate`,
    };
  }
  if (actor.kind === 'agent') {
    const agent = agentOf(input.snapshot, actor.refId);
    if (agent === undefined || agent.status !== 'active') {
      return {
        actors: [],
        reason: `Agent ${actor.displayName} is ${agent?.status ?? 'missing'}; pick an active teammate`,
      };
    }
  }
  return { actors: [actor], reason: null };
}

function resolveUnitLead(
  snapshot: EscalationDirectorySnapshot,
  startDepartmentId: string,
  mode: 'accountable' | 'any',
): ActorRecord | null {
  return resolveDepartmentChain({
    departments: snapshot.departments,
    memberships: snapshot.memberships,
    actors: snapshot.actors,
    startDepartmentId,
    mode,
  }).resolved;
}

function actorById(snapshot: EscalationDirectorySnapshot, actorId: string): ActorRecord | null {
  return snapshot.actors.find((actor) => actor.id === actorId) ?? null;
}

function agentOf(snapshot: EscalationDirectorySnapshot, agentId: string): AgentRecord | undefined {
  return snapshot.agents.find((agent) => agent.id === agentId);
}

function departmentById(
  snapshot: EscalationDirectorySnapshot,
  departmentId: string,
): DepartmentRecord | null {
  return snapshot.departments.find((department) => department.id === departmentId) ?? null;
}

function firstActiveUser(lead: ActorRecord | null, deputy: ActorRecord | null): ActorRecord | null {
  if (isActiveUser(lead)) {
    return lead;
  }
  return isActiveUser(deputy) ? deputy : null;
}

function isActiveUser(actor: ActorRecord | null): actor is ActorRecord {
  return actor !== null && actor.kind === 'user' && actor.status === 'active';
}

function modeLabel(mode: 'accountable' | 'any'): string {
  return mode === 'accountable' ? 'person lead or deputy' : 'lead or deputy';
}
