import type {
  EscalationEventKind,
  EscalationStepInput,
  EscalationTargetKind,
} from '@harnesys/contracts';
import type { DepartmentRecord } from '../department/department.ts';
import { EscalationInvalidStep } from './escalation.error.ts';
import type {
  EscalationEventRecord,
  EscalationPolicyRecord,
  EscalationStepRecord,
  EscalationUnitFilter,
} from './escalation.ts';

export const ESCALATION_MAX_STEPS = 10;
export const ESCALATION_MAX_NOTIFY_RECIPIENTS = 50;
export const ESCALATION_PROVIDER_LIMIT = 50;
export const ESCALATION_STALE_CLAIM_MS = 10 * 60 * 1000;
export const ESCALATION_MAX_ATTEMPTS = 3;

const ISSUE_ONLY_TARGETS = new Set(['assignee', 'assignee-department-lead']);
const SINGLE_TARGET_KINDS: ReadonlySet<EscalationTargetKind> = new Set([
  'subject-lead',
  'assignee-department-lead',
  'department-lead',
  'lead-chain',
  'actor',
]);

export function validateEscalationSteps(
  event: EscalationEventKind,
  steps: readonly EscalationStepInput[],
): void {
  if (steps.length === 0 || steps.length > ESCALATION_MAX_STEPS) {
    throw new EscalationInvalidStep(
      `An escalation policy needs 1–${ESCALATION_MAX_STEPS} steps; add or remove steps`,
      { steps: steps.length, max: ESCALATION_MAX_STEPS },
    );
  }
  for (const [index, step] of steps.entries()) {
    validateStep(event, step, index);
  }
}

function validateStep(event: EscalationEventKind, step: EscalationStepInput, index: number): void {
  if (!Number.isInteger(step.afterMinutes)) {
    throw new EscalationInvalidStep(
      `Step ${index + 1}: afterMinutes must be a whole number of minutes`,
      { index, afterMinutes: step.afterMinutes },
    );
  }
  if (step.afterMinutes < 0 && event !== 'issue.overdue') {
    throw new EscalationInvalidStep(
      `Step ${index + 1}: negative offsets are only allowed for issue.overdue; use 0 or more minutes`,
      { index, event, afterMinutes: step.afterMinutes },
    );
  }
  if (event === 'approval.pending') {
    validateApprovalStep(step, index);
    return;
  }
  validateIssueStep(step, index);
}

function validateApprovalStep(step: EscalationStepInput, index: number): void {
  if (step.action.kind !== 'notify') {
    throw new EscalationInvalidStep(
      `Step ${index + 1}: approval escalation can only notify people; use the notify action`,
      { index, actionKind: step.action.kind },
    );
  }
  if (ISSUE_ONLY_TARGETS.has(step.target.kind)) {
    throw new EscalationInvalidStep(
      `Step ${index + 1}: ${step.target.kind} cannot resolve for an approval; target a unit lead, the lead chain, an org role, unit members or an actor`,
      { index, targetKind: step.target.kind },
    );
  }
}

function validateIssueStep(step: EscalationStepInput, index: number): void {
  if (step.action.kind === 'assign' && !SINGLE_TARGET_KINDS.has(step.target.kind)) {
    throw new EscalationInvalidStep(
      `Step ${index + 1}: assign needs exactly one actor; target the subject lead, assignee lead, a unit lead, the lead chain or a specific actor`,
      { index, targetKind: step.target.kind },
    );
  }
}

export function isEscalationStepDue(input: {
  step: EscalationStepRecord;
  anchorAt: string;
  effectiveFrom: string;
  now: string;
}): boolean {
  const anchorMs = Date.parse(input.anchorAt);
  const effectiveMs = Date.parse(input.effectiveFrom);
  const nowMs = Date.parse(input.now);
  if (!Number.isFinite(anchorMs) || !Number.isFinite(effectiveMs) || !Number.isFinite(nowMs)) {
    return false;
  }
  return anchorMs >= effectiveMs && nowMs >= anchorMs + input.step.afterMinutes * 60_000;
}

export function winningEscalationPolicy(input: {
  policies: readonly EscalationPolicyRecord[];
  event: EscalationEventKind;
  owningDepartmentId: string | null;
  departments: readonly DepartmentRecord[];
}): EscalationPolicyRecord | null {
  const enabled = input.policies.filter((policy) => policy.enabled);
  const orgPolicy =
    enabled.find((policy) => policy.event === input.event && policy.departmentId === null) ?? null;
  if (input.owningDepartmentId === null) {
    return orgPolicy;
  }
  const byId = new Map(input.departments.map((department) => [department.id, department]));
  const byUnit = new Map(
    enabled
      .filter((policy) => policy.event === input.event && policy.departmentId !== null)
      .map((policy) => [policy.departmentId, policy] as const),
  );
  const visited = new Set<string>();
  let current = byId.get(input.owningDepartmentId) ?? null;
  while (current !== null && !visited.has(current.id)) {
    visited.add(current.id);
    const policy = byUnit.get(current.id);
    if (policy !== undefined) {
      return policy;
    }
    current = current.parentId === null ? null : (byId.get(current.parentId) ?? null);
  }
  return orgPolicy;
}

export function subtreeDepartmentIds(
  departments: readonly DepartmentRecord[],
  rootId: string,
): string[] {
  const children = new Map<string, string[]>();
  for (const department of departments) {
    if (department.parentId === null) {
      continue;
    }
    const list = children.get(department.parentId) ?? [];
    list.push(department.id);
    children.set(department.parentId, list);
  }
  const ids: string[] = [];
  const queue = [rootId];
  const visited = new Set<string>();
  while (queue.length > 0) {
    const id = queue.shift();
    if (id === undefined || visited.has(id)) {
      continue;
    }
    visited.add(id);
    ids.push(id);
    queue.push(...(children.get(id) ?? []));
  }
  return ids;
}

export function escalationUnitFilterForPolicy(input: {
  policy: EscalationPolicyRecord;
  policies: readonly EscalationPolicyRecord[];
  departments: readonly DepartmentRecord[];
}): EscalationUnitFilter {
  if (input.policy.departmentId !== null) {
    return {
      kind: 'include',
      departmentIds: subtreeDepartmentIds(input.departments, input.policy.departmentId),
    };
  }
  const covered = new Set<string>();
  for (const policy of input.policies) {
    if (!policy.enabled || policy.event !== input.policy.event || policy.departmentId === null) {
      continue;
    }
    for (const id of subtreeDepartmentIds(input.departments, policy.departmentId)) {
      covered.add(id);
    }
  }
  return { kind: 'exclude', departmentIds: [...covered] };
}

export function pendingStepsAtAnchor(
  steps: readonly EscalationStepRecord[],
  events: readonly EscalationEventRecord[],
  anchorAt: string,
): EscalationStepRecord[] {
  const claimed = new Set(
    events.filter((event) => event.anchorAt === anchorAt).map((event) => event.stepId),
  );
  return steps.filter((step) => !claimed.has(step.id));
}

export type ManualEscalationSelection =
  | { step: EscalationStepRecord; reason: null }
  | { step: null; reason: 'effective-from' | 'no-step' };

export function manualEscalationSelection(input: {
  policy: EscalationPolicyRecord;
  events: readonly EscalationEventRecord[];
  anchorAt: string;
}): ManualEscalationSelection {
  if (input.anchorAt < input.policy.effectiveFrom) {
    return { step: null, reason: 'effective-from' };
  }
  const step = pendingStepsAtAnchor(input.policy.steps, input.events, input.anchorAt)[0];
  return step === undefined ? { step: null, reason: 'no-step' } : { step, reason: null };
}
