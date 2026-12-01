import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { hasOpenBlockers } from '../../domain/issue/dependency-cycle.ts';
import { evaluateGuards, type GuardFailure } from '../../domain/issue/guard.ts';
import {
  IssueArchivedException,
  IssueBoardArchivedException,
  IssueBoardNotFoundException,
  IssueNotFoundException,
} from '../../domain/issue/issue.error.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { issueClosedChecker } from './issue-rule-support.ts';

export interface ActiveIssueContext {
  issue: IssueRecord;
  board: IssueBoardRecord;
}

export interface GuardEvaluationPorts {
  issues: IssueRepositoryPort;
  boards: IssueBoardRepositoryPort;
  labels: IssueLabelRepositoryPort;
  dependencies: IssueDependencyRepositoryPort;
}

export interface ResolveGuardFailuresInput {
  orgId: string;
  issue: IssueRecord;
  board: IssueBoardRecord;
  ruleId: string | null;
  ports: GuardEvaluationPorts;
}

export function resolveGuardFailures(input: ResolveGuardFailuresInput): GuardFailure[] {
  if (input.ruleId === null) {
    return [];
  }
  const rule = input.board.rules.find((row) => row.id === input.ruleId);
  if (!rule) {
    return [];
  }
  const isClosed = issueClosedChecker({
    orgId: input.orgId,
    issues: input.ports.issues,
    boards: input.ports.boards,
  });
  return evaluateGuards(rule.guards, {
    sourceId: input.issue.sourceId,
    branch: input.issue.branch,
    labels: input.issue.labels,
    hasOpenBlockers: hasOpenBlockers(
      input.ports.dependencies.listAll(input.orgId),
      input.issue.id,
      isClosed,
    ),
    labelExists: (labelId) => input.ports.labels.findById(input.orgId, labelId) !== undefined,
  });
}

export function loadActiveIssueAndBoard(
  issues: IssueRepositoryPort,
  boards: IssueBoardRepositoryPort,
  orgId: string,
  issueId: string,
): ActiveIssueContext {
  const issue = issues.findById(orgId, issueId);
  if (!issue) {
    throw new IssueNotFoundException(issueId);
  }
  const board: IssueBoardRecord | undefined = boards.findById(orgId, issue.boardId);
  if (!board) {
    throw new IssueBoardNotFoundException(issue.boardId);
  }
  if (board.status === 'archived') {
    throw new IssueBoardArchivedException(board.id);
  }
  if (issue.archivedAt !== null) {
    throw new IssueArchivedException(issue.id);
  }
  return { issue, board };
}

export function loadActiveIssue(
  issues: IssueRepositoryPort,
  boards: IssueBoardRepositoryPort,
  orgId: string,
  issueId: string,
): IssueRecord {
  return loadActiveIssueAndBoard(issues, boards, orgId, issueId).issue;
}
