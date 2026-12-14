import type {
  ActorRef,
  IssueCap,
  IssueEscalationWatch,
  IssueNext,
  IssueNextOnSettleRule,
  IssueNextOnStatusEntryRule,
  IssueNextWatchdog,
  IssueReason,
  RunSettledOutcome,
} from '@harnesys/contracts';
import { RUN_SETTLED_OUTCOMES } from '@harnesys/contracts';
import { toActorRef } from '../../domain/actor/actor.ts';
import type { BoardRuleRecord, IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueDependencyRecord, IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import type {
  IssueAttemptsSnapshot,
  IssueExecutionJournalPort,
} from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { resolveFire } from '../../domain/issue/resolve-fire.ts';
import { type EngineIssue, type EngineRefs } from '../../domain/issue/rule-engine.ts';
import { effectiveMaxRunsPerStatus } from './dispatch-run-cap.ts';
import { buildIssueReason } from './issue-reason.ts';
import { rulesMatchingSettled, toEngineIssue } from './issue-rule-support.ts';
import type { RuleDirectoryService } from './rule-directory.service.ts';

export interface IssueProjectionsDeps {
  journal: IssueExecutionJournalPort;
  labels: IssueLabelRepositoryPort;
  directory: Pick<RuleDirectoryService, 'snapshot'>;
}

export interface IssueProjectionsFacts {
  orgId: string;
  issue: IssueRecord;
  board: IssueBoardRecord | null;
  activeExecution: IssueExecution | null;
  attempts: IssueAttemptsSnapshot;
  dependencies: IssueDependencyRecord[];
  lastSettled: IssueExecution | null;
  isDependencyClosed: (issueId: string) => Promise<boolean>;
  refs: EngineRefs | null;
  openBlockers: boolean;
  escalation: IssueEscalationWatch | null;
  statusEntryStatusKey: string | null;
}

export async function buildIssueProjections(
  deps: IssueProjectionsDeps,
  facts: IssueProjectionsFacts,
): Promise<{ reason: IssueReason | null; next: IssueNext }> {
  const reason = await buildIssueReason(deps, {
    orgId: facts.orgId,
    issue: facts.issue,
    board: facts.board,
    activeExecution: facts.activeExecution,
    attempts: facts.attempts,
    dependencies: facts.dependencies,
    lastSettled: facts.lastSettled,
    isDependencyClosed: facts.isDependencyClosed,
  });
  const next = buildIssueNext({
    issue: facts.issue,
    board: facts.board,
    refs: facts.refs,
    openBlockers: facts.openBlockers,
    attempts: facts.attempts,
    reason,
    escalation: facts.escalation,
    statusEntryStatusKey: facts.statusEntryStatusKey,
  });
  return { reason, next };
}

export interface IssueNextFacts {
  issue: IssueRecord;
  board: IssueBoardRecord | null;
  refs: EngineRefs | null;
  openBlockers: boolean;
  attempts: IssueAttemptsSnapshot;
  reason: IssueReason | null;
  escalation: IssueEscalationWatch | null;
  statusEntryStatusKey?: string | null;
}

export function buildIssueNext(facts: IssueNextFacts): IssueNext {
  const engineIssue =
    facts.board !== null && facts.refs !== null
      ? toEngineIssue(facts.issue, facts.openBlockers, facts.attempts)
      : null;
  const statusEntryStatusKey = facts.statusEntryStatusKey ?? engineIssue?.statusKey ?? null;
  return {
    ...(facts.board !== null && facts.refs !== null && engineIssue !== null
      ? {
          onSettle: onSettleRules(facts.board, engineIssue, facts.refs),
          onStatusEntry: onStatusEntryRules(
            facts.board,
            engineIssue,
            facts.refs,
            facts.openBlockers,
            statusEntryStatusKey,
          ),
          ...(statusEntryStatusKey === null
            ? {}
            : { onStatusEntryStatusKey: statusEntryStatusKey }),
        }
      : {}),
    ...(facts.escalation === null ? {} : { watchdog: watchdogOf(facts.escalation) }),
    ...(facts.board === null
      ? {}
      : { cap: capOf(facts.board, facts.issue.statusKey, facts.attempts) }),
    ...(facts.reason === null ? {} : { reason: facts.reason }),
  };
}

function onSettleRules(
  board: IssueBoardRecord,
  engineIssue: EngineIssue,
  refs: EngineRefs,
): IssueNextOnSettleRule[] {
  const matched = new Map<string, RunSettledOutcome[]>();
  for (const outcome of RUN_SETTLED_OUTCOMES) {
    for (const rule of rulesMatchingSettled({
      board,
      issue: engineIssue,
      refs,
      outcome,
      statusKey: engineIssue.statusKey,
      verdict: null,
      ignoreVerdictFilter: true,
    })) {
      const outcomes = matched.get(rule.id) ?? [];
      outcomes.push(outcome);
      matched.set(rule.id, outcomes);
    }
  }
  return [...matched.entries()].map(([ruleId, outcomes]) => {
    const rule = board.rules.find((row) => row.id === ruleId);
    return {
      ruleId,
      ...(rule?.name === undefined ? {} : { name: rule.name }),
      outcomes,
      assignee: rule === undefined ? null : settleAssignee(rule, engineIssue, refs),
      targetStatusKey: rule === undefined ? null : settleTargetStatusKey(rule),
      verdicts:
        rule !== undefined && rule.trigger.type === 'run_settled'
          ? (rule.trigger.verdicts ?? null)
          : null,
      noVerdict:
        rule !== undefined && rule.trigger.type === 'run_settled'
          ? rule.trigger.noVerdict === true
          : false,
    };
  });
}

function settleTargetStatusKey(rule: BoardRuleRecord): string | null {
  for (const action of rule.actions) {
    if (action.type === 'set_status') {
      return action.statusKey;
    }
  }
  return null;
}

function settleAssignee(
  rule: BoardRuleRecord,
  engineIssue: EngineIssue,
  refs: EngineRefs,
): ActorRef | null {
  const action = rule.actions.find((row) => row.type === 'assign');
  if (action === undefined || action.type !== 'assign') {
    return null;
  }
  const resolved = refs.resolveAssignTarget(action.target, engineIssue.assigneeActorId);
  return resolved.actor === null ? null : toActorRef(resolved.actor);
}

function onStatusEntryRules(
  board: IssueBoardRecord,
  engineIssue: EngineIssue,
  refs: EngineRefs,
  openBlockers: boolean,
  statusKey: string | null,
): IssueNextOnStatusEntryRule[] {
  if (statusKey === null) {
    return [];
  }
  const resolved = resolveFire({
    rules: board.rules,
    event: { type: 'status_entered', statusKey },
    issue: engineIssue,
    refs,
    explicitAssignee: null,
    hasOpenBlockers: openBlockers,
  });
  return resolved.matchedRuleIds.map((ruleId) => {
    const rule = board.rules.find((row) => row.id === ruleId);
    return {
      ruleId,
      ...(rule?.name === undefined ? {} : { name: rule.name }),
    };
  });
}

function watchdogOf(watch: IssueEscalationWatch): IssueNextWatchdog {
  return {
    policyId: watch.policyId,
    nextActionKind: watch.nextActionKind,
    nextStepAt: watch.nextStepAt,
  };
}

function capOf(
  board: IssueBoardRecord,
  statusKey: string,
  attempts: IssueAttemptsSnapshot,
): IssueCap {
  const maxRunsPerStatus = effectiveMaxRunsPerStatus(board, statusKey);
  return {
    maxRunsPerStatus,
    attempts: attempts.status,
    reached: attempts.status >= maxRunsPerStatus,
  };
}
