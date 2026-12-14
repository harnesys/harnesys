import type { IssueEscalationWatch } from '@harnesys/contracts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import {
  EscalationEventRepositoryPort,
  EscalationPolicyRepositoryPort,
} from '../../domain/escalation/escalation.port.ts';
import { pendingStepsAtAnchor } from '../../domain/escalation/escalation-policy.ts';
import {
  escalationStatusScopeKind,
  winningEscalationStatusAgedPolicy,
} from '../../domain/escalation/escalation-status-aged.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { issueOwningDepartmentId } from './escalation-issue-context.service.ts';

export interface IssueEscalationWatchDeps {
  policies: Pick<EscalationPolicyRepositoryPort, 'list'>;
  departments: Pick<DepartmentRegistryPort, 'list'>;
  memberships: Pick<DepartmentMembershipPort, 'listByActor'>;
  events: Pick<EscalationEventRepositoryPort, 'listBySubject'>;
}

const WATCH_HISTORY_LIMIT = 200;

export async function issueEscalationWatch(
  deps: IssueEscalationWatchDeps,
  input: {
    orgId: string;
    issue: IssueRecord;
    boardDepartmentId: string | null | undefined;
    openBlockers?: boolean;
    anchorAt?: string | null;
  },
): Promise<IssueEscalationWatch | null> {
  const { issue } = input;
  const anchorAt =
    input.anchorAt === undefined ? (issue.statusEnteredAt ?? null) : input.anchorAt;
  if (
    input.openBlockers === true ||
    issue.closedAt !== null ||
    issue.archivedAt !== null ||
    anchorAt === null
  ) {
    return null;
  }
  const [policies, departments] = await Promise.all([
    deps.policies.list(input.orgId),
    deps.departments.list(input.orgId),
  ]);
  const policy = winningEscalationStatusAgedPolicy({
    policies,
    statusKey: issue.statusKey,
    boardId: issue.boardId,
    owningDepartmentId: await issueOwningDepartmentId(deps.memberships, {
      orgId: input.orgId,
      issue,
      board: { departmentId: input.boardDepartmentId ?? null },
    }),
    departments,
  });
  if (policy === null) {
    return null;
  }
  const history = await deps.events.listBySubject(
    input.orgId,
    'issue',
    issue.id,
    WATCH_HISTORY_LIMIT,
  );
  const schedulable = Date.parse(anchorAt) >= Date.parse(policy.effectiveFrom);
  const pending = schedulable ? pendingStepsAtAnchor(policy.steps, history, anchorAt) : [];
  const next = pending[0] ?? null;
  return {
    policyId: policy.id,
    policyName: policy.name,
    scope: escalationStatusScopeKind({
      departmentId: policy.departmentId,
      boardId: policy.boardId ?? null,
    }),
    departmentId: policy.departmentId,
    boardId: policy.boardId ?? null,
    statuses: policy.statusKeys ?? [],
    inStatusSince: anchorAt,
    nextStepPosition: next?.position ?? null,
    nextAfterMinutes: next?.afterMinutes ?? null,
    nextStepAt:
      next === null
        ? null
        : new Date(Date.parse(anchorAt) + next.afterMinutes * 60_000).toISOString(),
    nextActionKind: next?.action.kind ?? null,
  };
}
