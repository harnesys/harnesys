import type {
  CreateEscalationPolicyBody,
  EscalationAction,
  EscalationActionKind,
  EscalationEventKind,
  EscalationPolicyPublic,
  EscalationStepInput,
  EscalationStepPublic,
  EscalationTarget,
  EscalationTargetKind,
  UpdateEscalationPolicyBody,
} from '@harnesys/contracts';
import {
  escalationActionAllowedForEvent,
  escalationActionAllowedForTarget,
  escalationEventLabel,
  escalationTargetAllowedForEvent,
  escalationTargetIsSingleActor,
} from '@/entities/escalation';

export interface EscalationStepDraft {
  afterMinutes: string;
  targetKind: EscalationTargetKind;
  departmentId: string;
  actorId: string;
  role: 'owner' | 'admin';
  actionKind: EscalationActionKind;
  statusKey: string;
}

export interface EscalationPolicyDraft {
  name: string;
  event: EscalationEventKind;
  enabled: boolean;
  steps: EscalationStepDraft[];
}

export const ESCALATION_MAX_STEPS = 10;

export function emptyStepDraft(): EscalationStepDraft {
  return {
    afterMinutes: '120',
    targetKind: 'subject-lead',
    departmentId: '',
    actorId: '',
    role: 'owner',
    actionKind: 'notify',
    statusKey: '',
  };
}

export function emptyPolicyDraft(event: EscalationEventKind): EscalationPolicyDraft {
  return {
    name: `${escalationEventLabel(event)} policy`,
    event,
    enabled: true,
    steps: [emptyStepDraft()],
  };
}

export function policyDraftFromPolicy(policy: EscalationPolicyPublic): EscalationPolicyDraft {
  return {
    name: policy.name,
    event: policy.event,
    enabled: policy.enabled,
    steps: policy.steps.map(stepDraftFromStep),
  };
}

function stepDraftFromStep(step: EscalationStepPublic): EscalationStepDraft {
  return {
    afterMinutes: String(step.afterMinutes),
    targetKind: step.target.kind,
    departmentId: targetDepartmentId(step.target),
    actorId: step.target.kind === 'actor' ? step.target.actorId : '',
    role: step.target.kind === 'org-role' ? step.target.role : 'owner',
    actionKind: step.action.kind,
    statusKey: step.action.kind === 'set_status' ? step.action.statusKey : '',
  };
}

function targetDepartmentId(target: EscalationTarget): string {
  if (target.kind === 'department-lead' || target.kind === 'department-members') {
    return target.departmentId;
  }
  if (target.kind === 'lead-chain') {
    return target.departmentId ?? '';
  }
  return '';
}

export function parseAfterMinutes(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && Number.isInteger(parsed) ? parsed : null;
}

export function stepValidationProblems(
  step: EscalationStepDraft,
  event: EscalationEventKind,
): string[] {
  const problems: string[] = [];
  const afterMinutes = parseAfterMinutes(step.afterMinutes);
  if (afterMinutes === null) {
    problems.push('After minutes must be a whole number');
  } else if (afterMinutes < 0 && event !== 'issue.overdue') {
    problems.push('Negative offsets are only allowed for issue.overdue');
  }
  if (!escalationTargetAllowedForEvent(event, step.targetKind)) {
    problems.push('This target cannot resolve for approvals');
  }
  if (
    (step.targetKind === 'department-lead' || step.targetKind === 'department-members') &&
    step.departmentId.length === 0
  ) {
    problems.push('Pick a unit for this target');
  }
  if (step.targetKind === 'actor' && step.actorId.length === 0) {
    problems.push('Pick an actor for this target');
  }
  if (!escalationActionAllowedForEvent(event, step.actionKind)) {
    problems.push('Approval policies can only notify');
  }
  if (!escalationActionAllowedForTarget(step.actionKind, step.targetKind)) {
    problems.push('Assign needs a single-actor target');
  }
  if (step.actionKind === 'set_status' && step.statusKey.trim().length === 0) {
    problems.push('Set status needs a status key');
  }
  return problems;
}

export function validatePolicyDraft(draft: EscalationPolicyDraft): string[] {
  const problems: string[] = [];
  if (draft.name.trim().length === 0) {
    problems.push('Policy name is required');
  }
  if (draft.steps.length === 0) {
    problems.push('Add at least one step');
  }
  if (draft.steps.length > ESCALATION_MAX_STEPS) {
    problems.push(`Use at most ${ESCALATION_MAX_STEPS} steps`);
  }
  for (const [index, step] of draft.steps.entries()) {
    for (const problem of stepValidationProblems(step, draft.event)) {
      problems.push(`Step ${index + 1}: ${problem}`);
    }
  }
  return problems;
}

function targetFromDraft(step: EscalationStepDraft): EscalationTarget | null {
  switch (step.targetKind) {
    case 'subject-lead':
    case 'assignee':
    case 'assignee-department-lead':
      return { kind: step.targetKind };
    case 'department-lead':
    case 'department-members':
      return step.departmentId.length > 0
        ? { kind: step.targetKind, departmentId: step.departmentId }
        : null;
    case 'lead-chain':
      return {
        kind: 'lead-chain',
        departmentId: step.departmentId.length > 0 ? step.departmentId : null,
      };
    case 'org-role':
      return { kind: 'org-role', role: step.role };
    case 'actor':
      return step.actorId.length > 0 ? { kind: 'actor', actorId: step.actorId } : null;
  }
}

function actionFromDraft(step: EscalationStepDraft): EscalationAction | null {
  switch (step.actionKind) {
    case 'notify':
      return { kind: 'notify' };
    case 'assign':
      return { kind: 'assign' };
    case 'set_status': {
      const statusKey = step.statusKey.trim();
      return statusKey.length > 0 ? { kind: 'set_status', statusKey } : null;
    }
  }
}

function buildStepInput(
  step: EscalationStepDraft,
  event: EscalationEventKind,
): EscalationStepInput | null {
  if (stepValidationProblems(step, event).length > 0) {
    return null;
  }
  const afterMinutes = parseAfterMinutes(step.afterMinutes);
  const target = targetFromDraft(step);
  const action = actionFromDraft(step);
  if (afterMinutes === null || target === null || action === null) {
    return null;
  }
  return { afterMinutes, target, action };
}

export function buildSteps(draft: EscalationPolicyDraft): EscalationStepInput[] | null {
  const steps: EscalationStepInput[] = [];
  for (const step of draft.steps) {
    const input = buildStepInput(step, draft.event);
    if (input === null) {
      return null;
    }
    steps.push(input);
  }
  return steps;
}

export function createBodyFromDraft(
  draft: EscalationPolicyDraft,
  departmentId: string | null,
): CreateEscalationPolicyBody | null {
  const steps = buildSteps(draft);
  if (steps === null) {
    return null;
  }
  return {
    name: draft.name.trim(),
    departmentId,
    event: draft.event,
    enabled: draft.enabled,
    steps,
  };
}

export function updateBodyFromDraft(
  draft: EscalationPolicyDraft,
): UpdateEscalationPolicyBody | null {
  const steps = buildSteps(draft);
  if (steps === null) {
    return null;
  }
  return { name: draft.name.trim(), enabled: draft.enabled, steps };
}

export function replaceStepAt(
  steps: readonly EscalationStepDraft[],
  index: number,
  next: EscalationStepDraft,
): EscalationStepDraft[] {
  return steps.map((step, current) => (current === index ? next : step));
}

export function removeStepAt(
  steps: readonly EscalationStepDraft[],
  index: number,
): EscalationStepDraft[] {
  return steps.filter((_, current) => current !== index);
}

export function moveStep(
  steps: readonly EscalationStepDraft[],
  index: number,
  direction: -1 | 1,
): EscalationStepDraft[] {
  const target = index + direction;
  if (target < 0 || target >= steps.length) {
    return [...steps];
  }
  const next = [...steps];
  const current = next[index];
  const swap = next[target];
  if (current === undefined || swap === undefined) {
    return next;
  }
  next[index] = swap;
  next[target] = current;
  return next;
}

export function isAssignableTargetKind(kind: EscalationTargetKind): boolean {
  return escalationTargetIsSingleActor(kind);
}

export function sanitizeStepForEvent(
  step: EscalationStepDraft,
  event: EscalationEventKind,
): EscalationStepDraft {
  const targetKind = escalationTargetAllowedForEvent(event, step.targetKind)
    ? step.targetKind
    : 'subject-lead';
  let actionKind: EscalationActionKind = 'notify';
  if (
    escalationActionAllowedForEvent(event, step.actionKind) &&
    escalationActionAllowedForTarget(step.actionKind, targetKind)
  ) {
    actionKind = step.actionKind;
  }
  return { ...step, targetKind, actionKind };
}
