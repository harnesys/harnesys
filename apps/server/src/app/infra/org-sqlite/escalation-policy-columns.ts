import type {
  EscalationAction,
  EscalationActionKind,
  EscalationTarget,
  EscalationTargetKind,
} from '@harnesys/contracts';

export function targetColumns(target: EscalationTarget): {
  targetKind: EscalationTargetKind;
  targetId: string | null;
} {
  switch (target.kind) {
    case 'department-lead':
    case 'department-members':
      return { targetKind: target.kind, targetId: target.departmentId };
    case 'lead-chain':
      return { targetKind: target.kind, targetId: target.departmentId ?? null };
    case 'org-role':
      return { targetKind: target.kind, targetId: target.role };
    case 'actor':
      return { targetKind: target.kind, targetId: target.actorId };
    case 'subject-lead':
    case 'assignee':
    case 'assignee-department-lead':
      return { targetKind: target.kind, targetId: null };
  }
}

export function targetFromColumns(kind: string, targetId: string | null): EscalationTarget {
  switch (kind) {
    case 'department-lead':
      return targetFromDepartment(kind, targetId);
    case 'department-members':
      return targetFromDepartment(kind, targetId);
    case 'lead-chain':
      return { kind: 'lead-chain', departmentId: targetId };
    case 'org-role':
      return { kind: 'org-role', role: orgRoleOf(targetId) };
    case 'actor':
      return { kind: 'actor', actorId: requiredTargetId(kind, targetId) };
    case 'subject-lead':
      return { kind: 'subject-lead' };
    case 'assignee':
      return { kind: 'assignee' };
    case 'assignee-department-lead':
      return { kind: 'assignee-department-lead' };
    default:
      throw new Error(`unknown escalation target kind: ${kind}`);
  }
}

function targetFromDepartment(
  kind: 'department-lead' | 'department-members',
  targetId: string | null,
): EscalationTarget {
  const departmentId = requiredTargetId(kind, targetId);
  return kind === 'department-lead'
    ? { kind: 'department-lead', departmentId }
    : { kind: 'department-members', departmentId };
}

function orgRoleOf(targetId: string | null): 'owner' | 'admin' {
  if (targetId === 'owner' || targetId === 'admin') {
    return targetId;
  }
  throw new Error(`escalation org-role target has an invalid role: ${targetId ?? 'null'}`);
}

function requiredTargetId(kind: string, targetId: string | null): string {
  if (targetId === null) {
    throw new Error(`escalation target ${kind} is missing target_id`);
  }
  return targetId;
}

export function actionColumns(action: EscalationAction): {
  actionKind: EscalationActionKind;
  actionConfig: Record<string, string>;
} {
  return action.kind === 'set_status'
    ? { actionKind: action.kind, actionConfig: { statusKey: action.statusKey } }
    : { actionKind: action.kind, actionConfig: {} };
}

export function actionFromColumns(kind: string, actionConfig: string): EscalationAction {
  if (kind === 'notify') {
    return { kind: 'notify' };
  }
  if (kind === 'assign') {
    return { kind: 'assign' };
  }
  if (kind === 'set_status') {
    const config = parseActionConfig(actionConfig);
    const statusKey = config.statusKey;
    if (typeof statusKey !== 'string' || statusKey.length === 0) {
      throw new Error('escalation set_status action is missing statusKey');
    }
    return { kind: 'set_status', statusKey };
  }
  throw new Error(`unknown escalation action kind: ${kind}`);
}

function parseActionConfig(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}
