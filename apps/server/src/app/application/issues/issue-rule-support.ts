import type { Logger } from '@harnesys/brix';
import type { RuleTrace } from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueChangeKind } from '../../domain/issue/issue-events.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import type { ResolvedFire } from '../../domain/issue/resolve-fire.ts';
import type { EngineIssue, EngineRefs } from '../../domain/issue/rule-engine.ts';

export function engineRefs(input: {
  board: IssueBoardRecord;
  labels: IssueLabelRepositoryPort;
  agents: AgentRegistryPort;
  orgId: string;
}): EngineRefs {
  const keys = new Set(input.board.statuses.map((status) => status.key));
  return {
    statusExists: (statusKey) => keys.has(statusKey),
    labelExists: (labelId) => input.labels.findById(input.orgId, labelId) !== undefined,
    agentExists: (agentId) => input.agents.findById(input.orgId, agentId) !== undefined,
  };
}

export function toEngineIssue(issue: IssueRecord, hasOpenBlockers: boolean): EngineIssue {
  return {
    statusKey: issue.statusKey,
    labels: issue.labels,
    priority: issue.priority,
    type: issue.type,
    hasOpenBlockers,
  };
}

export function issueClosedChecker(input: {
  orgId: string;
  issues: IssueRepositoryPort;
  boards: IssueBoardRepositoryPort;
}): (issueId: string) => boolean {
  return (issueId) => {
    const issue = input.issues.findById(input.orgId, issueId);
    if (!issue) {
      return true;
    }
    const board = input.boards.findById(input.orgId, issue.boardId);
    if (!board) {
      return true;
    }
    const category = board.statuses.find((status) => status.key === issue.statusKey)?.category;
    return category === 'finished' || category === 'cancelled';
  };
}

export function boardStatusIsClosed(board: IssueBoardRecord, statusKey: string): boolean {
  const category = board.statuses.find((status) => status.key === statusKey)?.category;
  return category === 'finished' || category === 'cancelled';
}

export function issueStatusChangeKind(
  board: IssueBoardRecord,
  previousStatusKey: string,
  nextStatusKey: string,
): IssueChangeKind {
  const wasClosed = boardStatusIsClosed(board, previousStatusKey);
  const isClosed = boardStatusIsClosed(board, nextStatusKey);
  if (isClosed && !wasClosed) {
    return 'closed';
  }
  if (!isClosed && wasClosed) {
    return 'reopened';
  }
  return 'status';
}

export function resolveAssignee(
  explicit: string | null | undefined,
  firedAgentId: string | null,
  unassign: boolean,
  current: string | null,
): string | null {
  if (explicit !== undefined) {
    return explicit;
  }
  if (firedAgentId !== null) {
    return firedAgentId;
  }
  if (unassign) {
    return null;
  }
  return current;
}

export function ruleTraceOf(resolved: ResolvedFire): RuleTrace {
  return {
    ruleId: resolved.ruleId,
    matchedRuleIds: resolved.matchedRuleIds,
    skippedRules: resolved.skippedRules,
  };
}

export function warnResolvedOutcome(
  log: Logger,
  orgId: string,
  boardId: string,
  resolved: ResolvedFire,
): void {
  const dead = resolved.skippedRules.filter((entry) => entry.reason === 'dead-ref');
  if (dead.length > 0) {
    log.warn(
      { orgId, boardId, ruleIds: dead.map((entry) => entry.ruleId) },
      'board rules skipped for dead references',
    );
  }
  if (resolved.stop === null) {
    return;
  }
  log.warn(
    { orgId, boardId, reason: resolved.stop.reason, statusKey: resolved.stop.statusKey },
    'board rule cascade stopped',
  );
}
