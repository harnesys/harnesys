import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { blockingFailures, joinGuardReasons, skipFailures } from '../../domain/issue/guard.ts';
import type { IssueFireReason, IssuePatch, IssueRecord } from '../../domain/issue/issue.ts';
import { appendFireTrail } from '../../domain/issue/issue.ts';
import type { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { ResolvedFire } from '../../domain/issue/resolve-fire.ts';
import { type GuardEvaluationPorts, resolveGuardFailures } from './issue-guards.ts';
import { resolveAssignee } from './issue-rule-support.ts';

export interface GuardSuppression {
  blockedReason: string | null;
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

export async function persistSuppressedGuardFire(
  issues: IssueRepositoryPort,
  input: {
    orgId: string;
    issue: IssueRecord;
    agentId: string;
    statusKey: string;
    reason: IssueFireReason;
    ruleId?: string | null;
    now: string;
    blockedReason: string | null;
    patch?: IssuePatch;
  },
): Promise<IssueRecord> {
  const { orgId, issue, agentId, statusKey, reason, ruleId, now, blockedReason, patch } = input;
  return issues.update(orgId, issue.id, {
    ...patch,
    blockedReason,
    fireTrail: appendFireTrail(issue.fireTrail, {
      agentId,
      statusKey,
      ...(ruleId ? { ruleId } : {}),
      reason,
      outcome: 'suppressed',
      at: now,
    }),
    updatedAt: now,
  });
}

export async function persistSuppressedGuardTransition(
  issues: IssueRepositoryPort,
  input: {
    orgId: string;
    issue: IssueRecord;
    board: IssueBoardRecord;
    resolved: ResolvedFire;
    explicit: string | null | undefined;
    labelIds: string[];
    now: string;
    blockedReason: string | null;
    agentId: string;
  },
): Promise<IssueRecord> {
  const { orgId, issue, board, resolved, explicit, labelIds, now, blockedReason, agentId } = input;
  const category = board.statuses.find(
    (status) => status.key === resolved.finalStatusKey,
  )?.category;
  return persistSuppressedGuardFire(issues, {
    orgId,
    issue,
    agentId,
    statusKey: resolved.finalStatusKey,
    reason: resolved.reason,
    ruleId: resolved.ruleId,
    now,
    blockedReason,
    patch: {
      statusKey: resolved.finalStatusKey,
      labels: labelIds,
      assigneeAgentId: resolveAssignee(explicit, null, resolved.unassign, issue.assigneeAgentId),
      closedAt:
        category === 'finished' || category === 'cancelled' ? (issue.closedAt ?? now) : null,
    },
  });
}
