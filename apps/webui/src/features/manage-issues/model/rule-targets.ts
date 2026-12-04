import type { ActorPublic, AssignmentTarget, RuleNotificationTarget } from '@harnesys/contracts';
import type { Department } from '@/entities/department';

export function assignTargetLabel(
  target: AssignmentTarget,
  actors: readonly ActorPublic[],
  departments: readonly Department[],
): string {
  if (target.kind === 'assignee-department-lead') {
    return "Assignee's unit lead";
  }
  if (target.kind === 'department-lead') {
    const department = departments.find((item) => item.id === target.departmentId);
    return department ? `${department.name} lead` : 'Unit lead';
  }
  return actors.find((actor) => actor.id === target.actorId)?.displayName ?? 'Actor';
}

export function notificationTargetLabel(
  target: RuleNotificationTarget,
  actors: readonly ActorPublic[],
  departments: readonly Department[],
): string {
  switch (target.targetKind) {
    case 'actor':
      return actors.find((actor) => actor.id === target.actorId)?.displayName ?? 'Actor';
    case 'department-lead': {
      const department = departments.find((item) => item.id === target.departmentId);
      return department ? `${department.name} lead` : 'Unit lead';
    }
    case 'department-members': {
      const department = departments.find((item) => item.id === target.departmentId);
      return department ? `${department.name} members` : 'Unit members';
    }
    case 'org-role':
      return target.role === 'owner' ? 'Org owner' : 'Org admin';
    case 'assignee':
      return 'Assignee';
    case 'assignee-department-lead':
      return "Assignee's unit lead";
    case 'author':
      return 'Issue author';
  }
}
