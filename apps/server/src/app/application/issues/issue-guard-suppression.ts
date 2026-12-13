import type { AssignmentTarget } from '@harnesys/contracts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { blockingFailures, joinGuardReasons, skipFailures } from '../../domain/issue/guard.ts';
import type { IssueFireReason, IssuePatch, IssueRecord } from '../../domain/issue/issue.ts';
import { appendFireTrail } from '../../domain/issue/issue.ts';
import type { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { ResolvedFire } from '../../domain/issue/resolve-fire.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { AssignmentService } from './assignment.service.ts';
import { type GuardEvaluationPorts, resolveGuardFailures } from './issue-guards.ts';
import { persistIssueStatus } from './issue-status-assignment.ts';

export interface GuardSuppression {
  blockedReason: string | null;
}

interface SuppressedGuardFireInput {
  issue: IssueRecord;
  agentId: string;
  statusKey: string;
  reason: IssueFireReason;
  ruleId?: string | null;
  now: string;
  blockedReason: string | null;
}

export interface GuardTransitionDeps {
  issues: IssueRepositoryPort;
  boards: IssueBoardRepositoryPort;
  assignments: AssignmentService;
  transactions: OrgTransactionPort;
}

export async function resolveGuardSuppression(input: {
  orgId: string;
  issue: IssueRecord;
  board: IssueBoardRecord;
  ruleId: string | null;
  ports: GuardEvaluationPorts;
}): Promise<GuardSuppression | null> {
  if (input.ruleId === null) {
    return null;
  }
  const failures = await resolveGuardFailures(input);
  const blocking = blockingFailures(failures);
  if (blocking.length > 0) {
    return { blockedReason: joinGuardReasons(blocking) };
  }
  return skipFailures(failures).length > 0 ? { blockedReason: null } : null;
}

export function suppressedGuardPatch(input: SuppressedGuardFireInput): IssuePatch {
  return {
    blockedReason: input.blockedReason,
    fireTrail: appendFireTrail(input.issue.fireTrail, {
      agentId: input.agentId,
      statusKey: input.statusKey,
      ...(input.ruleId ? { ruleId: input.ruleId } : {}),
      reason: input.reason,
      outcome: 'suppressed',
      ...(input.blockedReason === null ? {} : { reasonCode: 'blocked-by-guard' }),
      at: input.now,
    }),
    updatedAt: input.now,
  };
}

export async function persistSuppressedGuardFire(
  issues: IssueRepositoryPort,
  input: SuppressedGuardFireInput & { orgId: string; patch?: IssuePatch },
): Promise<IssueRecord> {
  return issues.update(input.orgId, input.issue.id, {
    ...input.patch,
    ...suppressedGuardPatch(input),
  });
}

export async function persistSuppressedGuardTransition(
  deps: GuardTransitionDeps,
  input: {
    orgId: string;
    issue: IssueRecord;
    resolved: ResolvedFire;
    assignmentTarget: AssignmentTarget | null | undefined;
    labelIds: string[];
    now: string;
    blockedReason: string | null;
    agentId: string;
    byActorId: string | null;
  },
): Promise<IssueRecord> {
  return await persistIssueStatus({
    ...deps,
    orgId: input.orgId,
    issue: input.issue,
    finalStatusKey: input.resolved.finalStatusKey,
    assignmentTarget: input.assignmentTarget,
    assignmentReason: 'rule',
    assignmentRuleId: input.resolved.assignment?.ruleId ?? null,
    assignmentNote: null,
    labelIds: input.labelIds,
    now: input.now,
    byActorId: input.byActorId,
    patch: suppressedGuardPatch({
      issue: input.issue,
      agentId: input.agentId,
      statusKey: input.resolved.finalStatusKey,
      reason: input.resolved.reason,
      ruleId: input.resolved.assignment?.ruleId ?? null,
      now: input.now,
      blockedReason: input.blockedReason,
    }),
  });
}
