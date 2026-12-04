import type { EscalationEventKind, EscalationPolicyPublic } from '@harnesys/contracts';
import type { Department } from '@/entities/department';
import { departmentPath } from './structure';

export interface InheritedPolicy {
  policy: EscalationPolicyPublic;
  sourceName: string;
}

export function inheritedPolicy(
  policies: readonly EscalationPolicyPublic[],
  departments: readonly Department[],
  departmentId: string | null,
  event: EscalationEventKind,
): InheritedPolicy | null {
  if (departmentId === null) {
    return null;
  }
  const ancestors = departmentPath(departments, departmentId).slice(0, -1).reverse();
  for (const unit of ancestors) {
    const policy = policies.find(
      (item) => item.departmentId === unit.id && item.event === event && item.enabled,
    );
    if (policy) {
      return { policy, sourceName: unit.name };
    }
  }
  const orgPolicy = policies.find(
    (item) => item.departmentId === null && item.event === event && item.enabled,
  );
  return orgPolicy ? { policy: orgPolicy, sourceName: 'the organization' } : null;
}
