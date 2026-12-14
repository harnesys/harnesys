import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { evaluateGuards, type GuardFailure } from '../../domain/issue/guard.ts';
import {
  IssueArchivedException,
  IssueBoardArchivedException,
  IssueBoardNotFoundException,
  IssueNotFoundException,
} from '../../domain/issue/issue.error.ts';
import type { IssueDependencyRecord, IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { hasOpenBlockersAsync, issueClosedChecker } from './issue-rule-support.ts';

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
  dependencies?: IssueDependencyRecord[];
  ports: GuardEvaluationPorts;
}

export async function resolveGuardFailures(
  input: ResolveGuardFailuresInput,
): Promise<GuardFailure[]> {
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
  const labelIds = new Set(
    (await input.ports.labels.listByOrg(input.orgId)).map((label) => label.id),
  );
  const dependencies = input.dependencies ?? (await input.ports.dependencies.listAll(input.orgId));
  return evaluateGuards(rule.guards, {
    sourceId: input.issue.sourceId,
    branch: input.issue.branch,
    labels: input.issue.labels,
    hasOpenBlockers: await hasOpenBlockersAsync(dependencies, input.issue.id, isClosed),
    labelExists: (labelId) => labelIds.has(labelId),
  });
}

export async function loadActiveIssueAndBoard(
  issues: IssueRepositoryPort,
  boards: IssueBoardRepositoryPort,
  orgId: string,
  issueId: string,
): Promise<ActiveIssueContext> {
  const issue = await issues.findById(orgId, issueId);
  if (!issue) {
    throw new IssueNotFoundException(issueId);
  }
  const board: IssueBoardRecord | undefined = await boards.findById(orgId, issue.boardId);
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

export async function loadActiveIssue(
  issues: IssueRepositoryPort,
  boards: IssueBoardRepositoryPort,
  orgId: string,
  issueId: string,
): Promise<IssueRecord> {
  return (await loadActiveIssueAndBoard(issues, boards, orgId, issueId)).issue;
}
