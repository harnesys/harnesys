import type { Logger } from '@harnesys/brix';
import type { RuleAction, RuleCondition, RuleTrace } from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssueDependencyRecord, IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueChangeKind } from '../../domain/issue/issue-events.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import type { ResolvedFire } from '../../domain/issue/resolve-fire.ts';
import type { EngineIssue, EngineRefs } from '../../domain/issue/rule-engine.ts';

export async function engineRefs(input: {
  board: IssueBoardRecord;
  labels: IssueLabelRepositoryPort;
  agents: AgentRegistryPort;
  orgId: string;
}): Promise<EngineRefs> {
  const keys = new Set(input.board.statuses.map((status) => status.key));
  const refs = collectRuleRefs(input.board);
  const labelIds = await knownLabelIds(input.labels, input.orgId, refs.labelIds);
  const agentIds = knownAgentIds(input.agents, input.orgId, refs.agentIds);
  return {
    statusExists: (statusKey) => keys.has(statusKey),
    labelExists: (labelId) => labelIds.has(labelId),
    agentExists: (agentId) => agentIds.has(agentId),
  };
}

function collectRuleRefs(board: IssueBoardRecord): {
  labelIds: Set<string>;
  agentIds: Set<string>;
} {
  const labelIds = new Set<string>();
  const agentIds = new Set<string>();
  for (const rule of board.rules) {
    collectConditionRefs(rule.conditions, labelIds);
    collectActionRefs(rule.actions, labelIds, agentIds);
  }
  return { labelIds, agentIds };
}

function collectConditionRefs(conditions: RuleCondition[], labelIds: Set<string>): void {
  for (const condition of conditions) {
    if (condition.type === 'has_label' || condition.type === 'has_not_label') {
      labelIds.add(condition.labelId);
    }
  }
}

function collectActionRefs(
  actions: RuleAction[],
  labelIds: Set<string>,
  agentIds: Set<string>,
): void {
  for (const action of actions) {
    if (action.type === 'assign_agent' || action.type === 'wake_agent') {
      agentIds.add(action.agentId);
    }
    if (action.type === 'add_label' || action.type === 'remove_label') {
      labelIds.add(action.labelId);
    }
  }
}

async function knownLabelIds(
  labels: IssueLabelRepositoryPort,
  orgId: string,
  candidates: Set<string>,
): Promise<Set<string>> {
  const known = new Set<string>();
  for (const labelId of candidates) {
    if ((await labels.findById(orgId, labelId)) !== undefined) {
      known.add(labelId);
    }
  }
  return known;
}

function knownAgentIds(
  agents: AgentRegistryPort,
  orgId: string,
  candidates: Set<string>,
): Set<string> {
  const known = new Set<string>();
  for (const agentId of candidates) {
    if (agents.findById(orgId, agentId) !== undefined) {
      known.add(agentId);
    }
  }
  return known;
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
}): (issueId: string) => Promise<boolean> {
  return async (issueId) => {
    const issue = await input.issues.findById(input.orgId, issueId);
    if (!issue) {
      return true;
    }
    const board = await input.boards.findById(input.orgId, issue.boardId);
    if (!board) {
      return true;
    }
    const category = board.statuses.find((status) => status.key === issue.statusKey)?.category;
    return category === 'finished' || category === 'cancelled';
  };
}

export async function hasOpenBlockersAsync(
  dependencies: IssueDependencyRecord[],
  issueId: string,
  isClosed: (issueId: string) => Promise<boolean>,
): Promise<boolean> {
  for (const dep of dependencies) {
    if (dep.issueId !== issueId || dep.type !== 'blocks') {
      continue;
    }
    if (!(await isClosed(dep.dependsOnIssueId))) {
      return true;
    }
  }
  return false;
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
