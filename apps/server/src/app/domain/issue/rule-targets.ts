import type {
  AssigneeKind,
  AssignmentTarget,
  RuleNotificationTarget,
  RuleSkipReason,
} from '@harnesys/contracts';
import type { ActorRecord } from '../actor/actor.ts';
import type { AgentRecord } from '../agent/agent.ts';
import type { DepartmentMemberRecord, DepartmentRecord } from '../department/department.ts';
import { primaryDepartmentIdOf, resolveDepartmentChain } from '../department/department-chain.ts';
import type { BoardRuleRecord } from './board.ts';

export interface RuleDirectorySnapshot {
  actors: readonly ActorRecord[];
  departments: readonly DepartmentRecord[];
  memberships: readonly DepartmentMemberRecord[];
  agents: readonly AgentRecord[];
  orgRoleActorIds: {
    owner: readonly string[];
    admin: readonly string[];
  };
}

export interface AssignTargetResolution {
  actor: ActorRecord | null;
  reason: RuleSkipReason | null;
}

export interface NotifyTargetResolution {
  actors: ActorRecord[];
  reason: RuleSkipReason | null;
}

export interface NotifyResolutionContext {
  assigneeActorId: string | null;
  authorActorId: string | null;
}

export function resolveRuleAssignTarget(input: {
  snapshot: RuleDirectorySnapshot;
  target: AssignmentTarget;
  assigneeActorId: string | null;
}): AssignTargetResolution {
  switch (input.target.kind) {
    case 'actor':
      return activeActor(input.snapshot, input.target.actorId);
    case 'department-lead':
      return departmentLead(input.snapshot, input.target.departmentId, 'any');
    case 'assignee-department-lead': {
      const primary = assigneePrimaryDepartment(input.snapshot, input.assigneeActorId);
      if (primary.kind === 'reason') {
        return { actor: null, reason: primary.reason };
      }
      return departmentLead(input.snapshot, primary.departmentId, 'any');
    }
  }
}

export function resolveRuleNotifyTargets(input: {
  snapshot: RuleDirectorySnapshot;
  target: RuleNotificationTarget;
  context: NotifyResolutionContext;
}): NotifyTargetResolution {
  switch (input.target.targetKind) {
    case 'actor':
      return single(activeActor(input.snapshot, input.target.actorId));
    case 'department-lead':
      return single(departmentLead(input.snapshot, input.target.departmentId, 'accountable'));
    case 'department-members':
      return departmentMembers(input.snapshot, input.target.departmentId);
    case 'org-role':
      return orgRole(input.snapshot, input.target.role);
    case 'assignee':
      return assigneeNotify(input.snapshot, input.context.assigneeActorId);
    case 'assignee-department-lead': {
      const primary = assigneePrimaryDepartment(input.snapshot, input.context.assigneeActorId);
      if (primary.kind === 'reason') {
        return { actors: [], reason: primary.reason };
      }
      return single(departmentLead(input.snapshot, primary.departmentId, 'accountable'));
    }
    case 'author':
      return single(activeActorById(input.snapshot, input.context.authorActorId));
  }
}

export function assigneeKindOf(
  snapshot: RuleDirectorySnapshot,
  actorId: string | null,
): AssigneeKind {
  if (actorId === null) {
    return 'none';
  }
  const actor = actorById(snapshot, actorId);
  if (actor === null) {
    return 'none';
  }
  return actor.kind;
}

export function ruleAuthorActorId(
  snapshot: RuleDirectorySnapshot,
  rule: Pick<BoardRuleRecord, 'createdByActorId' | 'createdByUserId'>,
): string | null {
  if (rule.createdByActorId !== null && rule.createdByActorId !== undefined) {
    return actorById(snapshot, rule.createdByActorId)?.id ?? null;
  }
  if (rule.createdByUserId === null) {
    return null;
  }
  return (
    snapshot.actors.find((actor) => actor.kind === 'user' && actor.refId === rule.createdByUserId)
      ?.id ?? null
  );
}

function single(resolution: AssignTargetResolution): NotifyTargetResolution {
  return resolution.actor === null
    ? { actors: [], reason: resolution.reason }
    : { actors: [resolution.actor], reason: null };
}

function activeActorById(
  snapshot: RuleDirectorySnapshot,
  actorId: string | null,
): AssignTargetResolution {
  if (actorId === null) {
    return { actor: null, reason: 'unresolved-target' };
  }
  return activeActor(snapshot, actorId);
}

function activeActor(snapshot: RuleDirectorySnapshot, actorId: string): AssignTargetResolution {
  const actor = actorById(snapshot, actorId);
  if (actor === null) {
    return { actor: null, reason: 'unresolved-target' };
  }
  if (actor.status === 'departed') {
    return { actor: null, reason: 'departed-target' };
  }
  if (actor.status !== 'active') {
    return { actor: null, reason: 'unsupported-target' };
  }
  if (actor.kind === 'agent') {
    const agent = snapshot.agents.find((row) => row.id === actor.refId);
    if (agent === undefined || agent.status !== 'active') {
      return { actor: null, reason: 'unsupported-target' };
    }
  }
  return { actor, reason: null };
}

function departmentLead(
  snapshot: RuleDirectorySnapshot,
  departmentId: string,
  mode: 'accountable' | 'any',
): AssignTargetResolution {
  if (!snapshot.departments.some((department) => department.id === departmentId)) {
    return { actor: null, reason: 'unresolved-target' };
  }
  const chain = resolveDepartmentChain({
    departments: snapshot.departments,
    memberships: snapshot.memberships,
    actors: snapshot.actors,
    startDepartmentId: departmentId,
    mode,
  });
  return chain.resolved === null
    ? { actor: null, reason: 'unresolved-target' }
    : { actor: chain.resolved, reason: null };
}

function departmentMembers(
  snapshot: RuleDirectorySnapshot,
  departmentId: string,
): NotifyTargetResolution {
  if (!snapshot.departments.some((department) => department.id === departmentId)) {
    return { actors: [], reason: 'unresolved-target' };
  }
  const actors: ActorRecord[] = [];
  for (const membership of snapshot.memberships) {
    if (membership.departmentId !== departmentId) {
      continue;
    }
    const actor = actorById(snapshot, membership.actorId);
    if (actor === null || actor.kind !== 'user' || actor.status !== 'active') {
      continue;
    }
    if (!actors.some((row) => row.id === actor.id)) {
      actors.push(actor);
    }
  }
  return actors.length === 0
    ? { actors: [], reason: 'unresolved-target' }
    : { actors, reason: null };
}

function orgRole(snapshot: RuleDirectorySnapshot, role: 'owner' | 'admin'): NotifyTargetResolution {
  const actors = snapshot.orgRoleActorIds[role]
    .map((actorId) => actorById(snapshot, actorId))
    .filter(
      (actor): actor is ActorRecord =>
        actor !== null && actor.kind === 'user' && actor.status === 'active',
    )
    .sort(
      (left, right) =>
        left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id),
    );
  return actors.length === 0
    ? { actors: [], reason: 'unresolved-target' }
    : { actors, reason: null };
}

function assigneeNotify(
  snapshot: RuleDirectorySnapshot,
  assigneeActorId: string | null,
): NotifyTargetResolution {
  if (assigneeActorId === null) {
    return { actors: [], reason: 'unresolved-target' };
  }
  const assignee = actorById(snapshot, assigneeActorId);
  if (assignee === null) {
    return { actors: [], reason: 'unresolved-target' };
  }
  if (assignee.status === 'departed') {
    return { actors: [], reason: 'departed-target' };
  }
  if (assignee.status !== 'active') {
    return { actors: [], reason: 'unsupported-target' };
  }
  if (assignee.kind === 'user') {
    return { actors: [assignee], reason: null };
  }
  const agent = snapshot.agents.find((row) => row.id === assignee.refId);
  const owner = agent?.ownerActorId ? actorById(snapshot, agent.ownerActorId) : null;
  if (owner !== null && owner.kind === 'user' && owner.status === 'active') {
    return { actors: [owner], reason: null };
  }
  return { actors: [], reason: 'unresolved-target' };
}

type PrimaryDepartmentResult =
  | { kind: 'department'; departmentId: string }
  | { kind: 'reason'; reason: RuleSkipReason };

function assigneePrimaryDepartment(
  snapshot: RuleDirectorySnapshot,
  assigneeActorId: string | null,
): PrimaryDepartmentResult {
  if (assigneeActorId === null) {
    return { kind: 'reason', reason: 'unresolved-target' };
  }
  const assignee = actorById(snapshot, assigneeActorId);
  if (assignee === null) {
    return { kind: 'reason', reason: 'unresolved-target' };
  }
  if (assignee.status === 'departed') {
    return { kind: 'reason', reason: 'departed-target' };
  }
  if (assignee.status !== 'active') {
    return { kind: 'reason', reason: 'unsupported-target' };
  }
  const departmentId = primaryDepartmentIdOf(snapshot.memberships, assigneeActorId);
  return departmentId === null
    ? { kind: 'reason', reason: 'unresolved-target' }
    : { kind: 'department', departmentId };
}

function actorById(snapshot: RuleDirectorySnapshot, actorId: string): ActorRecord | null {
  return snapshot.actors.find((actor) => actor.id === actorId) ?? null;
}
