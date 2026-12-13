import type { Logger } from '@harnesys/brix';
import type {
  RuleAction,
  RuleCondition,
  RuleTrace,
  RunSettledOutcome,
  StatusCategory,
} from '@harnesys/contracts';
import type { BoardRuleRecord, IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssueDependencyRecord, IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueChangeKind } from '../../domain/issue/issue-events.port.ts';
import type {
  IssueAttemptsSnapshot,
  IssueExecutionJournalPort,
} from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import type { ResolvedFire } from '../../domain/issue/resolve-fire.ts';
import {
  type EngineIssue,
  type EngineRefs,
  evaluateConditions,
  type RuleEvent,
  triggerMatches,
} from '../../domain/issue/rule-engine.ts';
import {
  assigneeKindOf,
  type RuleDirectorySnapshot,
  resolveRuleAssignTarget,
  resolveRuleNotifyTargets,
  ruleAuthorActorId,
} from '../../domain/issue/rule-targets.ts';

export async function engineRefs(input: {
  board: IssueBoardRecord;
  labels: IssueLabelRepositoryPort;
  snapshot: RuleDirectorySnapshot;
  orgId: string;
}): Promise<EngineRefs> {
  const keys = new Set(input.board.statuses.map((status) => status.key));
  const labelIds = await knownLabelIds(input.labels, input.orgId, collectRuleLabelIds(input.board));
  return {
    statusExists: (statusKey) => keys.has(statusKey),
    labelExists: (labelId) => labelIds.has(labelId),
    agentExists: (agentId) => input.snapshot.agents.some((agent) => agent.id === agentId),
    assigneeKind: (actorId) => assigneeKindOf(input.snapshot, actorId),
    resolveAssignTarget: (target, assigneeActorId) =>
      resolveRuleAssignTarget({
        snapshot: input.snapshot,
        target,
        assigneeActorId,
      }),
    resolveNotifyTargets: (target, context) =>
      resolveRuleNotifyTargets({
        snapshot: input.snapshot,
        target,
        context,
      }),
    authorActorId: (rule) => ruleAuthorActorId(input.snapshot, rule),
  };
}

function collectRuleLabelIds(board: IssueBoardRecord): Set<string> {
  const labelIds = new Set<string>();
  for (const rule of board.rules) {
    collectConditionRefs(rule.conditions, labelIds);
    collectActionRefs(rule.actions, labelIds);
  }
  return labelIds;
}

function collectConditionRefs(conditions: RuleCondition[], labelIds: Set<string>): void {
  for (const condition of conditions) {
    if (condition.type === 'has_label' || condition.type === 'has_not_label') {
      labelIds.add(condition.labelId);
    }
  }
}

function collectActionRefs(actions: RuleAction[], labelIds: Set<string>): void {
  for (const action of actions) {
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

export async function engineAttempts(input: {
  journal: IssueExecutionJournalPort;
  orgId: string;
  issue: Pick<IssueRecord, 'id' | 'statusKey' | 'assigneeAgentId'>;
  statusKey?: string;
}): Promise<IssueAttemptsSnapshot> {
  return await input.journal.getAttemptsSnapshot(
    input.orgId,
    input.issue.id,
    input.statusKey ?? input.issue.statusKey,
    input.issue.assigneeAgentId,
  );
}

export function toEngineIssue(
  issue: IssueRecord,
  hasOpenBlockers: boolean,
  attempts: IssueAttemptsSnapshot | undefined,
): EngineIssue {
  return {
    statusKey: issue.statusKey,
    assigneeActorId: issue.assigneeActorId,
    labels: issue.labels,
    priority: issue.priority,
    type: issue.type,
    hasOpenBlockers,
    ...(attempts === undefined ? {} : { attempts }),
  };
}

export function rulesMatchingSettled(input: {
  board: IssueBoardRecord;
  issue: EngineIssue;
  refs: EngineRefs;
  outcome: RunSettledOutcome;
  statusKey: string;
  verdict: string | null;
  ignoreVerdictFilter?: boolean;
}): BoardRuleRecord[] {
  const event: RuleEvent = {
    type: 'run_settled',
    outcome: input.outcome,
    statusKey: input.statusKey,
    ...(input.verdict === null ? {} : { verdict: input.verdict }),
  };
  const matchOptions = input.ignoreVerdictFilter === true ? { ignoreVerdicts: true } : {};
  return input.board.rules.filter(
    (rule) =>
      rule.enabled &&
      triggerMatches(rule.trigger, event, matchOptions) &&
      evaluateConditions(rule.conditions, input.issue, input.refs, rule.id) === 'matched',
  );
}

export function issueCardIsClosed(issue: IssueRecord, board: IssueBoardRecord): boolean {
  return (
    issue.closedAt !== null ||
    issue.archivedAt !== null ||
    boardStatusIsClosed(board, issue.statusKey)
  );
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

export function boardStatusCategory(
  board: IssueBoardRecord,
  statusKey: string,
): StatusCategory | undefined {
  return board.statuses.find((status) => status.key === statusKey)?.category;
}

export function boardStatusIsClosed(board: IssueBoardRecord, statusKey: string): boolean {
  const category = boardStatusCategory(board, statusKey);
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

export function ruleTraceOf(resolved: ResolvedFire): RuleTrace {
  return {
    ruleId: resolved.assignment?.ruleId ?? null,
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

export function ruleAssigningActor(
  board: IssueBoardRecord,
  issue: IssueRecord,
  refs: EngineRefs,
): {
  ruleId: string | null;
  executionProfileId: string | null;
  ownerUserId: string | null;
  createdByActorId: string | null;
} {
  const event = { type: 'status_entered', statusKey: issue.statusKey } as const;
  for (const rule of board.rules) {
    if (!rule.enabled || !triggerMatches(rule.trigger, event)) {
      continue;
    }
    for (const action of rule.actions) {
      if (action.type !== 'assign') {
        continue;
      }
      const resolved = refs.resolveAssignTarget(action.target, issue.assigneeActorId);
      if (resolved.actor?.id === issue.assigneeActorId) {
        return {
          ruleId: rule.id,
          executionProfileId: action.executionProfileId ?? null,
          ownerUserId: rule.createdByUserId,
          createdByActorId: refs.authorActorId(rule),
        };
      }
    }
  }
  return { ruleId: null, executionProfileId: null, ownerUserId: null, createdByActorId: null };
}
