import type { AssignmentTarget } from '@harnesys/contracts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssuePatch, IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { ExplicitAssignment, ResolvedFire } from '../../domain/issue/resolve-fire.ts';
import type { AssignmentService } from './assignment.service.ts';
import { statusCategoryOf } from './issue-status-guards.ts';

export async function resolveExplicitAssignment(input: {
  assignments: AssignmentService;
  orgId: string;
  issue: IssueRecord;
  target: AssignmentTarget | null | undefined;
}): Promise<ExplicitAssignment | null> {
  if (input.target === undefined || input.target === null) {
    return null;
  }
  const actor = await input.assignments.resolveTargetActor(input.orgId, input.issue, input.target);
  return {
    target: input.target,
    actorId: actor.id,
    actorKind: actor.kind,
    agentId: actor.kind === 'agent' ? actor.refId : null,
  };
}

export function assignmentTargetOf(
  explicitTarget: AssignmentTarget | null | undefined,
  resolved: ResolvedFire,
): AssignmentTarget | null | undefined {
  if (explicitTarget === null) {
    return null;
  }
  if (resolved.assignment !== null) {
    return resolved.assignment.target;
  }
  if (resolved.unassign) {
    return null;
  }
  return undefined;
}

export async function persistIssueStatus(input: {
  orgId: string;
  issue: IssueRecord;
  finalStatusKey: string;
  assignmentTarget: AssignmentTarget | null | undefined;
  assignmentReason: 'manual' | 'rule';
  assignmentRuleId: string | null;
  labelIds: string[];
  now: string;
  byActorId: string | null;
  issues: IssueRepositoryPort;
  boards: IssueBoardRepositoryPort;
  assignments: AssignmentService;
}): Promise<IssueRecord> {
  const category = await statusCategoryOf(
    input.boards,
    input.orgId,
    input.issue.boardId,
    input.finalStatusKey,
  );
  const patch: IssuePatch = {
    statusKey: input.finalStatusKey,
    labels: input.labelIds,
    closedAt:
      category === 'finished' || category === 'cancelled'
        ? (input.issue.closedAt ?? input.now)
        : null,
    blockedReason: null,
    updatedAt: input.now,
  };
  const updated = await input.issues.update(input.orgId, input.issue.id, patch);
  if (input.assignmentTarget === undefined) {
    return updated;
  }
  if (input.assignmentTarget === null) {
    return (
      await input.assignments.unassign({
        orgId: input.orgId,
        issueId: updated.id,
        byActorId: input.byActorId,
        reason: input.assignmentReason,
      })
    ).issue;
  }
  return (
    await input.assignments.assign({
      orgId: input.orgId,
      issueId: updated.id,
      target: input.assignmentTarget,
      byActorId: input.byActorId,
      reason: input.assignmentReason,
      ruleId: input.assignmentRuleId,
    })
  ).issue;
}
