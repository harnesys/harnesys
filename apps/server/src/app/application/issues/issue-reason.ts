import type { IssueReason } from '@harnesys/contracts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { evaluateGuards, type GuardContext, type GuardFailure } from '../../domain/issue/guard.ts';
import type { IssueDependencyRecord, IssueRecord } from '../../domain/issue/issue.ts';
import {
  type IssueExecution,
  isActiveIssueExecutionState,
} from '../../domain/issue/issue-execution.ts';
import {
  type IssueAttemptsSnapshot,
  IssueExecutionJournalPort,
} from '../../domain/issue/issue-execution-journal.port.ts';
import {
  type IssueReasonCapacity,
  type IssueReasonInput,
  type IssueReasonSettledRun,
  resolveIssueReason,
} from '../../domain/issue/issue-reason.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { pickAssignment } from '../../domain/issue/pick-assignment.ts';
import {
  type EngineRefs,
  evaluateConditions,
  triggerMatches,
} from '../../domain/issue/rule-engine.ts';
import type { RuleDirectorySnapshot } from '../../domain/issue/rule-targets.ts';
import { effectiveMaxRunsPerStatus, runCapReachedText } from './dispatch-run-cap.ts';
import {
  engineRefs,
  hasOpenBlockersAsync,
  rulesMatchingSettled,
  toEngineIssue,
} from './issue-rule-support.ts';
import { type IssueOccupancy, resolveOccupancy } from './reconcile-occupancy.ts';
import type { RuleDirectoryService } from './rule-directory.service.ts';

export interface IssueReasonDeps {
  journal: IssueExecutionJournalPort;
  labels: IssueLabelRepositoryPort;
  directory: Pick<RuleDirectoryService, 'snapshot'>;
}

export interface IssueReasonFacts {
  orgId: string;
  issue: IssueRecord;
  board: IssueBoardRecord | null;
  activeExecution: IssueExecution | null;
  attempts: IssueAttemptsSnapshot;
  dependencies: IssueDependencyRecord[];
  lastSettled: IssueExecution | null;
  isDependencyClosed: (issueId: string) => Promise<boolean>;
}

export interface IssueReasonBatchDeps {
  labels: IssueLabelRepositoryPort;
  snapshot: RuleDirectorySnapshot;
}

export interface IssueReasonCard {
  facts: IssueReasonFacts;
  executions: IssueExecution[];
}

export interface IssueJournalFacts {
  activeExecution: IssueExecution | null;
  attempts: IssueAttemptsSnapshot;
  lastSettled: IssueExecution | null;
}

export async function buildIssueReason(
  deps: IssueReasonDeps,
  facts: IssueReasonFacts,
): Promise<IssueReason | null> {
  const [executions, refs] = await Promise.all([
    deps.journal.listByIssue(facts.orgId, facts.issue.id),
    (async () => {
      if (facts.board === null) {
        return null;
      }
      return await engineRefs({
        board: facts.board,
        labels: deps.labels,
        snapshot: await deps.directory.snapshot(facts.orgId),
        orgId: facts.orgId,
      });
    })(),
  ]);
  return assembleIssueReason(facts, refs, executions);
}

export async function buildIssueReasons(
  deps: IssueReasonBatchDeps,
  cards: IssueReasonCard[],
): Promise<(IssueReason | null)[]> {
  const refsByBoard = new Map<string, Promise<EngineRefs>>();
  return await Promise.all(
    cards.map(async (card) => {
      if (card.facts.board === null) {
        return await assembleIssueReason(card.facts, null, card.executions);
      }
      const board = card.facts.board;
      let refs = refsByBoard.get(board.id);
      if (refs === undefined) {
        refs = engineRefs({
          board,
          labels: deps.labels,
          snapshot: deps.snapshot,
          orgId: card.facts.orgId,
        });
        refsByBoard.set(board.id, refs);
      }
      return await assembleIssueReason(card.facts, await refs, card.executions);
    }),
  );
}

export function issueJournalFacts(issue: IssueRecord, rows: IssueExecution[]): IssueJournalFacts {
  return {
    activeExecution: activeExecutionOf(rows),
    attempts: attemptsOf(issue, rows),
    lastSettled: lastSettledOf(rows),
  };
}

function activeExecutionOf(rows: IssueExecution[]): IssueExecution | null {
  return rows.find((row) => isActiveIssueExecutionState(row.state)) ?? null;
}

function lastSettledOf(rows: IssueExecution[]): IssueExecution | null {
  return rows.find((row) => row.outcome !== null) ?? null;
}

function attemptsOf(issue: IssueRecord, rows: IssueExecution[]): IssueAttemptsSnapshot {
  const terminal = rows.filter((row) => row.outcome !== null && row.runId !== null);
  const byRule: Record<string, number> = {};
  for (const row of terminal) {
    if (row.ruleId !== null) {
      byRule[row.ruleId] = (byRule[row.ruleId] ?? 0) + 1;
    }
  }
  const inStatus = terminal.filter((row) => row.requestedStatus === issue.statusKey);
  return {
    status: inStatus.length,
    assignee:
      issue.assigneeAgentId === null
        ? 0
        : inStatus.filter((row) => row.agentId === issue.assigneeAgentId).length,
    byRule,
  };
}

async function assembleIssueReason(
  facts: IssueReasonFacts,
  refs: EngineRefs | null,
  executions: IssueExecution[],
): Promise<IssueReason | null> {
  const occupancy = resolveOccupancy({
    issue: facts.issue,
    activeExecution: facts.activeExecution,
    executions,
  });
  const occupancyInput = {
    kind: occupancy.kind,
    agentId: 'agentId' in occupancy ? occupancy.agentId : null,
  };
  const hasOpenBlockers = await hasOpenBlockersAsync(
    facts.dependencies,
    facts.issue.id,
    facts.isDependencyClosed,
  );
  const settledRun = occupancySettledRun(facts, refs, occupancy, hasOpenBlockers);
  return resolveIssueReason({
    statusKey: facts.issue.statusKey,
    statusCategory:
      facts.board === null
        ? null
        : (facts.board.statuses.find((status) => status.key === facts.issue.statusKey)?.category ??
          null),
    closedAt: facts.issue.closedAt,
    archivedAt: facts.issue.archivedAt,
    assigneeKind: facts.issue.assignee?.kind ?? null,
    hasActiveRun:
      facts.activeExecution !== null && isActiveIssueExecutionState(facts.activeExecution.state),
    occupancy: occupancyInput,
    cap:
      facts.board === null
        ? null
        : {
            attempts: facts.attempts.status,
            limit: effectiveMaxRunsPerStatus(facts.board, facts.issue.statusKey),
            detail: runCapReachedText(facts.attempts.status, facts.issue.statusKey),
          },
    capacity: capacityOf(facts),
    hasOpenBlockers,
    guardFailures: statusRuleGuardFailures(facts, refs, hasOpenBlockers),
    settledRun,
    desiredAgentId: statusRuleDesiredAgentId(facts, refs, hasOpenBlockers),
  } satisfies IssueReasonInput);
}

function capacityOf(facts: IssueReasonFacts): IssueReasonCapacity | null {
  const execution = facts.activeExecution;
  if (execution === null || execution.runId === null) {
    return null;
  }
  const last = facts.issue.fireTrail.at(-1);
  if (
    last === undefined ||
    last.outcome !== 'queued' ||
    last.reasonCode !== 'capacity' ||
    last.runId !== execution.runId
  ) {
    return null;
  }
  return { detail: last.error ?? null };
}

function statusRuleGuardFailures(
  facts: IssueReasonFacts,
  refs: EngineRefs | null,
  hasOpenBlockers: boolean,
): GuardFailure[] {
  if (facts.board === null || refs === null) {
    return [];
  }
  const issue = toEngineIssue(facts.issue, hasOpenBlockers, facts.attempts);
  const context: GuardContext = {
    sourceId: facts.issue.sourceId,
    branch: facts.issue.branch,
    labels: facts.issue.labels,
    hasOpenBlockers,
    labelExists: refs.labelExists,
  };
  return matchingStatusRules(facts.board, issue, refs).flatMap((rule) =>
    evaluateGuards(rule.guards, context),
  );
}

function statusRuleDesiredAgentId(
  facts: IssueReasonFacts,
  refs: EngineRefs | null,
  hasOpenBlockers: boolean,
): string | null {
  if (facts.board === null || refs === null) {
    return null;
  }
  const picked = pickAssignment({
    rules: facts.board.rules,
    issue: toEngineIssue(facts.issue, hasOpenBlockers, facts.attempts),
    refs,
  });
  return picked?.actorKind === 'agent' ? picked.agentId : null;
}

function matchingStatusRules(
  board: IssueBoardRecord,
  issue: ReturnType<typeof toEngineIssue>,
  refs: EngineRefs,
) {
  const event = { type: 'status_entered', statusKey: issue.statusKey } as const;
  return board.rules.filter(
    (rule) =>
      rule.enabled &&
      triggerMatches(rule.trigger, event) &&
      evaluateConditions(rule.conditions, issue, refs, rule.id) === 'matched',
  );
}

function occupancySettledRun(
  facts: IssueReasonFacts,
  refs: EngineRefs | null,
  occupancy: IssueOccupancy,
  hasOpenBlockers: boolean,
): IssueReasonSettledRun | null {
  const execution = occupancySettledExecution(facts, occupancy);
  if (execution === null) {
    return null;
  }
  const outcome = execution.outcome ?? null;
  if (outcome === null) {
    return null;
  }
  const engineIssue = toEngineIssue(facts.issue, hasOpenBlockers, facts.attempts);
  const matched =
    facts.board === null || refs === null
      ? []
      : rulesMatchingSettled({
          board: facts.board,
          issue: engineIssue,
          refs,
          outcome,
          statusKey: engineIssue.statusKey,
          verdict: execution.verdict ?? null,
        });
  return {
    outcome,
    ruleMatched: matched.length > 0,
    ruleAssigned: matched.some((rule) =>
      rule.actions.some(
        (action) =>
          action.type === 'assign' &&
          refs?.resolveAssignTarget(action.target, facts.issue.assigneeActorId).actor?.kind ===
            'agent',
      ),
    ),
  };
}

function occupancySettledExecution(
  facts: IssueReasonFacts,
  occupancy: IssueOccupancy,
): IssueExecution | null {
  if (
    occupancy.kind !== 'settled' ||
    facts.issue.statusEnteredAt == null ||
    facts.lastSettled === null
  ) {
    return null;
  }
  const anchorMs = Date.parse(facts.issue.statusEnteredAt);
  const run = facts.lastSettled;
  if (
    run.requestedStatus !== facts.issue.statusKey ||
    run.settledAt == null ||
    Date.parse(run.settledAt) < anchorMs
  ) {
    return null;
  }
  return run;
}
