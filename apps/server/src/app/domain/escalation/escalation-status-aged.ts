import type { DepartmentRecord } from '../department/department.ts';
import { EscalationStatusAgedInvalid, EscalationStatusSetOverlap } from './escalation.error.ts';
import type { EscalationPolicyRecord } from './escalation.ts';
import { departmentChainIds } from './escalation-policy.ts';

export type EscalationStatusScopeKind = 'board' | 'unit' | 'org';

export interface EscalationStatusAgedPolicyScope {
  orgId: string;
  departmentId: string | null;
  boardId: string | null;
}

export interface EscalationStatusAgedPolicyEntry {
  policyId: string;
  name: string;
  statusKeys: readonly string[];
  scope: EscalationStatusAgedPolicyScope;
}

export function escalationStatusScopeKind(
  scope: Pick<EscalationStatusAgedPolicyScope, 'departmentId' | 'boardId'>,
): EscalationStatusScopeKind {
  if (scope.boardId !== null) {
    return 'board';
  }
  if (scope.departmentId !== null) {
    return 'unit';
  }
  return 'org';
}

export function validateEscalationStatusAgedStatuses(statusKeys: readonly string[]): void {
  if (statusKeys.length === 0) {
    throw new EscalationStatusAgedInvalid(
      'A status_aged policy needs at least one status; add the statuses the policy watches',
      { statusKeys },
    );
  }
  const seen = new Set<string>();
  for (const statusKey of statusKeys) {
    if (statusKey.trim().length === 0) {
      throw new EscalationStatusAgedInvalid(
        'Status keys must be non-empty; remove blank entries from the status set',
        { statusKeys },
      );
    }
    if (seen.has(statusKey)) {
      throw new EscalationStatusAgedInvalid(
        `Status set must not contain duplicates: ${statusKey} appears more than once`,
        { statusKeys, duplicate: statusKey },
      );
    }
    seen.add(statusKey);
  }
}

export function validateEscalationStatusAgedScopeOverlap(
  policies: readonly EscalationStatusAgedPolicyEntry[],
): void {
  const byScope = new Map<string, EscalationStatusAgedPolicyEntry[]>();
  for (const policy of policies) {
    validateEscalationStatusAgedStatuses(policy.statusKeys);
    if (policy.scope.boardId !== null && policy.scope.departmentId !== null) {
      throw new EscalationStatusAgedInvalid(
        'A status_aged policy lives in exactly one scope; pick a board or a unit, not both',
        {
          policyId: policy.policyId,
          boardId: policy.scope.boardId,
          departmentId: policy.scope.departmentId,
        },
      );
    }
    const key = `${policy.scope.orgId}|${policy.scope.departmentId ?? ''}|${policy.scope.boardId ?? ''}`;
    const group = byScope.get(key);
    if (group === undefined) {
      byScope.set(key, [policy]);
    } else {
      group.push(policy);
    }
  }
  for (const group of byScope.values()) {
    assertScopeGroupDisjoint(group);
  }
}

function assertScopeGroupDisjoint(group: readonly EscalationStatusAgedPolicyEntry[]): void {
  for (let i = 0; i < group.length; i++) {
    const first = group[i];
    if (first === undefined) {
      continue;
    }
    for (let j = i + 1; j < group.length; j++) {
      const second = group[j];
      if (second === undefined) {
        continue;
      }
      const shared = first.statusKeys.find((statusKey) => second.statusKeys.includes(statusKey));
      if (shared === undefined) {
        continue;
      }
      throw new EscalationStatusSetOverlap(
        `Status ${shared} is watched by both "${first.name}" and "${second.name}" in the same ${escalationStatusScopeKind(first.scope)} scope; status sets within one scope must not overlap`,
        {
          scopeKind: escalationStatusScopeKind(first.scope),
          orgId: first.scope.orgId,
          departmentId: first.scope.departmentId,
          boardId: first.scope.boardId,
          statusKey: shared,
          policyIds: [first.policyId, second.policyId],
        },
      );
    }
  }
}

export function winningEscalationStatusAgedPolicy(input: {
  policies: readonly EscalationPolicyRecord[];
  statusKey: string;
  boardId: string | null;
  owningDepartmentId: string | null;
  departments: readonly DepartmentRecord[];
}): EscalationPolicyRecord | null {
  const enabled = input.policies.filter(
    (policy) =>
      policy.enabled &&
      policy.event === 'issue.status_aged' &&
      (policy.statusKeys ?? []).includes(input.statusKey),
  );
  if (input.boardId !== null) {
    const boardPolicy = enabled.find((policy) => (policy.boardId ?? null) === input.boardId);
    if (boardPolicy !== undefined) {
      return boardPolicy;
    }
  }
  const byUnit = new Map(
    enabled
      .filter((policy) => (policy.boardId ?? null) === null && policy.departmentId !== null)
      .map((policy) => [policy.departmentId, policy] as const),
  );
  if (input.owningDepartmentId !== null) {
    for (const id of departmentChainIds(input.departments, input.owningDepartmentId)) {
      const policy = byUnit.get(id);
      if (policy !== undefined) {
        return policy;
      }
    }
  }
  return (
    enabled.find((policy) => (policy.boardId ?? null) === null && policy.departmentId === null) ??
    null
  );
}
