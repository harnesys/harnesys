import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssueDependencyRecord, IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import type { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import type { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { type ResolvedAssignment, resolveFire } from '../../domain/issue/resolve-fire.ts';
import {
  engineAttempts,
  engineRefs,
  hasOpenBlockersAsync,
  issueClosedChecker,
  ruleAssigningActor,
  toEngineIssue,
} from './issue-rule-support.ts';
import type { DesiredDispatch, IssueOccupancy } from './reconcile-occupancy.ts';
import type { RuleDirectoryService } from './rule-directory.service.ts';

export async function resolveReconcilerDesired(input: {
  orgId: string;
  board: IssueBoardRecord;
  issue: IssueRecord;
  occupancy: IssueOccupancy;
  dependencies: IssueDependencyRecord[] | undefined;
  journal: IssueExecutionJournalPort | undefined;
  issues: IssueRepositoryPort;
  boards: IssueBoardRepositoryPort;
  labels: IssueLabelRepositoryPort;
  dependenciesRepo: IssueDependencyRepositoryPort;
  executions: IssueExecutionPort;
  ruleDirectory: RuleDirectoryService;
}): Promise<DesiredDispatch | null> {
  const { orgId, board, issue, occupancy } = input;
  if (issue.assignee?.kind === 'user') {
    return null;
  }
  const isClosed = issueClosedChecker({
    orgId,
    issues: input.issues,
    boards: input.boards,
  });
  const dependencies = input.dependencies ?? (await input.dependenciesRepo.listAll(orgId));
  const blocked = await hasOpenBlockersAsync(dependencies, issue.id, isClosed);
  const refs = await engineRefs({
    board,
    labels: input.labels,
    snapshot: await input.ruleDirectory.snapshot(orgId),
    orgId,
  });
  const attempts =
    input.journal === undefined
      ? undefined
      : await engineAttempts({ journal: input.journal, orgId, issue });
  const resolved = resolveFire({
    rules: board.rules,
    event: { type: 'status_entered', statusKey: issue.statusKey },
    issue: toEngineIssue(issue, blocked, attempts),
    refs,
    explicitAssignee: null,
    hasOpenBlockers: blocked,
  });
  const assignment = resolved.assignment;
  if (issue.assigneeActorId === null) {
    if (assignment === null || assignment.actorKind !== 'agent' || assignment.agentId === null) {
      return null;
    }
    return assignmentDispatch(assignment);
  }
  if (blocked || issue.assigneeAgentId === null) {
    return null;
  }
  if (assignment?.actorId === issue.assigneeActorId && assignment.agentId !== null) {
    return assignmentDispatch(assignment);
  }
  if (
    occupancy.kind === 'legacy' &&
    (await input.executions.findLatestByIssue(orgId, issue.id)) !== null
  ) {
    return null;
  }
  const matched = ruleAssigningActor(board, issue, refs);
  return {
    agentId: issue.assigneeAgentId,
    actorId: issue.assigneeActorId,
    ...matched,
  };
}

function assignmentDispatch(assignment: ResolvedAssignment): DesiredDispatch | null {
  if (assignment.agentId === null) {
    return null;
  }
  return {
    agentId: assignment.agentId,
    actorId: assignment.actorId,
    ruleId: assignment.ruleId,
    executionProfileId: assignment.executionProfileId,
    ownerUserId: assignment.ownerUserId,
  };
}
