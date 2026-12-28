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

export interface ReconcilerGateRequests {
  scriptSteps: readonly string[];
  workflowSteps: readonly string[];
}

export interface ReconcilerResolution {
  desired: DesiredDispatch | null;
  gateRequests: ReconcilerGateRequests;
}

const NO_GATE_REQUESTS: ReconcilerGateRequests = {
  scriptSteps: [],
  workflowSteps: [],
};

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
}): Promise<ReconcilerResolution> {
  const { orgId, board, issue, occupancy } = input;
  if (issue.assignee?.kind === 'user') {
    return { desired: null, gateRequests: NO_GATE_REQUESTS };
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
  const gateRequests = pendingGateRequests(resolved);
  const assignment = resolved.assignment;
  if (issue.assigneeActorId === null) {
    if (assignment === null || assignment.actorKind !== 'agent' || assignment.agentId === null) {
      return { desired: null, gateRequests };
    }
    return { desired: assignmentDispatch(assignment), gateRequests };
  }
  if (blocked || issue.assigneeAgentId === null) {
    return { desired: null, gateRequests };
  }
  if (assignment?.actorId === issue.assigneeActorId && assignment.agentId !== null) {
    return { desired: assignmentDispatch(assignment), gateRequests };
  }
  if (
    occupancy.kind === 'legacy' &&
    (await input.executions.findLatestByIssue(orgId, issue.id)) !== null
  ) {
    return { desired: null, gateRequests };
  }
  const matched = ruleAssigningActor(board, issue, refs);
  return {
    desired: {
      agentId: issue.assigneeAgentId,
      actorId: issue.assigneeActorId,
      ...matched,
    },
    gateRequests,
  };
}

function pendingGateRequests(resolved: {
  scriptRuns: readonly { step: string; phase: string }[];
  workflowRuns: readonly { step: string; phase: string }[];
}): ReconcilerGateRequests {
  return {
    scriptSteps: [
      ...new Set(resolved.scriptRuns.filter((run) => run.phase === 'gate').map((run) => run.step)),
    ],
    workflowSteps: [
      ...new Set(
        resolved.workflowRuns.filter((run) => run.phase === 'gate').map((run) => run.step),
      ),
    ],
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
