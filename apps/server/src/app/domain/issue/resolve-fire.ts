import type { ActorKind, AssignmentTarget } from '@harnesys/contracts';
import type { BoardRuleRecord } from './board.ts';
import type { IssueFireReason } from './issue.ts';
import {
  type EngineIssue,
  type EngineOutcome,
  type EngineRedispatch,
  type EngineRefs,
  type EngineScriptRun,
  type EngineStop,
  type EngineWorkflowRun,
  type RuleEvent,
  runRules,
  type SkippedRule,
} from './rule-engine.ts';

export interface ExplicitAssignment {
  target: AssignmentTarget;
  actorId: string;
  actorKind: ActorKind;
  agentId: string | null;
}

export interface ResolvedAssignment extends ExplicitAssignment {
  executionProfileId: string | null;
  ruleId: string | null;
  ownerUserId: string | null;
  createdByActorId: string | null;
}

export interface ResolvedNotification {
  ruleId: string;
  text: string;
  targetActorIds: string[];
}

export interface ResolvedFire {
  assignment: ResolvedAssignment | null;
  fireBlockedByBlockers: boolean;
  reason: IssueFireReason;
  finalStatusKey: string;
  addLabelIds: string[];
  removeLabelIds: string[];
  unassign: boolean;
  notifications: ResolvedNotification[];
  wakes: string[];
  redispatches: EngineRedispatch[];
  scriptRuns: EngineScriptRun[];
  workflowRuns: EngineWorkflowRun[];
  matchedRuleIds: string[];
  skippedRules: SkippedRule[];
  stop: EngineStop | null;
  stopped: boolean;
}

export interface ResolveFireInput {
  rules: BoardRuleRecord[];
  event: RuleEvent | RuleEvent[];
  issue: EngineIssue;
  refs: EngineRefs;
  explicitAssignee: ExplicitAssignment | null;
  hasOpenBlockers: boolean;
}

export function resolveFire(input: ResolveFireInput): ResolvedFire {
  const outcome = runRules({
    rules: input.rules,
    event: input.event,
    issue: input.issue,
    refs: input.refs,
  });
  return toResolvedFire(outcome, input);
}

export function applyLabelMutations(labels: string[], resolved: ResolvedFire): string[] {
  const removed = new Set(resolved.removeLabelIds);
  const next = labels.filter((labelId) => !removed.has(labelId));
  for (const labelId of resolved.addLabelIds) {
    if (!next.includes(labelId)) {
      next.push(labelId);
    }
  }
  return next;
}

function toResolvedFire(outcome: EngineOutcome, input: ResolveFireInput): ResolvedFire {
  const assignment = resolvedAssignment(outcome, input.explicitAssignee);
  const suppressedByBlockers = input.hasOpenBlockers && assignment?.actorKind === 'agent';
  return {
    assignment,
    fireBlockedByBlockers: suppressedByBlockers,
    reason: input.explicitAssignee !== null ? 'override' : 'rule',
    finalStatusKey: outcome.finalStatusKey,
    addLabelIds: outcome.addLabelIds,
    removeLabelIds: outcome.removeLabelIds,
    unassign: outcome.unassign,
    notifications: outcome.notifications,
    wakes: outcome.wakes.map((wake) => wake.agentId),
    redispatches: outcome.redispatches,
    scriptRuns: outcome.scriptRuns,
    workflowRuns: outcome.workflowRuns,
    matchedRuleIds: outcome.matchedRuleIds,
    skippedRules: outcome.skippedRules,
    stop: outcome.stop,
    stopped: outcome.stopped,
  };
}

function resolvedAssignment(
  outcome: EngineOutcome,
  explicit: ExplicitAssignment | null,
): ResolvedAssignment | null {
  if (explicit !== null) {
    return {
      ...explicit,
      executionProfileId: null,
      ruleId: null,
      ownerUserId: null,
      createdByActorId: null,
    };
  }
  const assign = outcome.assigns[0];
  if (assign === undefined) {
    return null;
  }
  return {
    target: assign.target,
    actorId: assign.actorId,
    actorKind: assign.actorKind,
    agentId: assign.agentId,
    executionProfileId: assign.executionProfileId,
    ruleId: assign.ruleId,
    ownerUserId: assign.createdByUserId,
    createdByActorId: assign.createdByActorId,
  };
}
