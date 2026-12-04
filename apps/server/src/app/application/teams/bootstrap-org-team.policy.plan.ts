import type { BoardStatus, EscalationStepInput, TeamBootstrapBody } from '@harnesys/contracts';
import type { DepartmentRecord } from '../../domain/department/department.ts';
import { validateEscalationSteps } from '../../domain/escalation/escalation-policy.ts';
import { TeamValidationException } from '../../domain/teams/team.error.ts';
import { boardStatusKeys } from './bootstrap-org-team.board.plan.ts';
import type { TeamBootstrapPlanPolicy } from './bootstrap-org-team.plan.ts';
import {
  assertUnitRef,
  type TeamBootstrapUnitIndex,
  unitRefKey,
} from './bootstrap-org-team.unit-index.ts';

export function planPolicies(
  body: TeamBootstrapBody,
  index: TeamBootstrapUnitIndex,
  boardStatuses: readonly BoardStatus[],
): TeamBootstrapPlanPolicy[] {
  const keys = new Set<string>();
  const scopes = new Set<string>();
  const statusKeys = boardStatusKeys(boardStatuses);
  const planned: TeamBootstrapPlanPolicy[] = [];
  for (const policy of body.escalationPolicies) {
    if (keys.has(policy.key)) {
      throw new TeamValidationException(`duplicate policy key "${policy.key}"`);
    }
    keys.add(policy.key);
    assertUnitRef(policy.unit, `policy ${policy.key} unit`, index);
    const scope = `${unitRefKey(policy.unit)}|${policy.event}`;
    if (scopes.has(scope)) {
      throw new TeamValidationException(
        `policy "${policy.key}" duplicates ${policy.event} on the same unit`,
      );
    }
    scopes.add(scope);
    try {
      validateEscalationSteps(policy.event, policy.steps);
    } catch (error) {
      throw new TeamValidationException(
        `policy "${policy.key}": ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    for (const step of policy.steps) {
      validatePolicyStepTarget(step, index.existingById);
      validatePolicyStepStatus(step, policy.key, statusKeys, boardStatuses);
    }
    planned.push({
      key: policy.key,
      name: policy.name,
      event: policy.event,
      unit: policy.unit,
      enabled: policy.enabled,
      steps: policy.steps,
    });
  }
  return planned;
}

function validatePolicyStepStatus(
  step: EscalationStepInput,
  policyKey: string,
  statusKeys: ReadonlySet<string>,
  boardStatuses: readonly BoardStatus[],
): void {
  if (step.action.kind !== 'set_status' || statusKeys.has(step.action.statusKey)) {
    return;
  }
  const known = boardStatuses.map((status) => status.key).join(', ');
  throw new TeamValidationException(
    `policy "${policyKey}" sets unknown board status "${step.action.statusKey}"; this bootstrap board defines statuses: ${known}. Use one of those status keys or remove the set_status action.`,
  );
}

function validatePolicyStepTarget(
  step: EscalationStepInput,
  existingById: ReadonlyMap<string, DepartmentRecord>,
): void {
  const target = step.target;
  if (target.kind === 'department-lead' || target.kind === 'department-members') {
    if (!existingById.has(target.departmentId)) {
      throw new TeamValidationException(
        `policy step references unknown unit ${target.departmentId}; targets take existing unit ids`,
      );
    }
  }
  if (
    target.kind === 'lead-chain' &&
    target.departmentId !== undefined &&
    target.departmentId !== null &&
    !existingById.has(target.departmentId)
  ) {
    throw new TeamValidationException(
      `policy step references unknown unit ${target.departmentId}; targets take existing unit ids`,
    );
  }
}
