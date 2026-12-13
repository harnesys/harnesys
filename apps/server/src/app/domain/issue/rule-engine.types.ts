import type {
  ActorKind,
  AssigneeKind,
  AssignmentTarget,
  IssueInactiveReason,
  IssuePriority,
  IssueType,
  RuleNotificationTarget,
  RuleSkipReason,
  RunSettledOutcome,
} from '@harnesys/contracts';
import type { BoardRuleRecord } from './board.ts';
import type {
  AssignTargetResolution,
  NotifyResolutionContext,
  NotifyTargetResolution,
} from './rule-targets.ts';

export const MAX_CASCADE_TRANSITIONS = 5;

export type RuleEvent =
  | { type: 'issue_created' }
  | { type: 'status_entered'; statusKey: string }
  | { type: 'run_settled'; outcome: RunSettledOutcome; statusKey?: string; verdict?: string };

export interface TriggerMatchOptions {
  ignoreVerdicts?: boolean;
}

export interface RuleAttemptsContext {
  status: number;
  assignee: number;
  byRule: Record<string, number>;
}

export interface EngineContext {
  state: EngineState;
  issue: EngineIssue;
  refs: EngineRefs;
  queue: RuleEvent[];
}

export interface EngineState {
  finalStatusKey: string;
  assigns: EngineAssign[];
  unassign: boolean;
  addLabelIds: string[];
  removeLabelIds: string[];
  notifications: EngineNotification[];
  wakes: EngineWake[];
  redispatches: EngineRedispatch[];
  matchedRuleIds: string[];
  skippedRules: SkippedRule[];
  visited: Set<string>;
  transitions: number;
  stop: EngineStop | null;
  stopped: boolean;
}

export interface EngineRefs {
  statusExists(statusKey: string): boolean;
  labelExists(labelId: string): boolean;
  agentExists(agentId: string): boolean;
  assigneeKind(actorId: string | null): AssigneeKind;
  resolveAssignTarget(
    target: AssignmentTarget,
    assigneeActorId: string | null,
  ): AssignTargetResolution;
  resolveNotifyTargets(
    target: RuleNotificationTarget,
    context: NotifyResolutionContext,
  ): NotifyTargetResolution;
  authorActorId(rule: Pick<BoardRuleRecord, 'createdByActorId' | 'createdByUserId'>): string | null;
}

export interface EngineIssue {
  statusKey: string;
  assigneeActorId: string | null;
  labels: string[];
  priority: IssuePriority;
  type: IssueType;
  hasOpenBlockers: boolean;
  attempts?: RuleAttemptsContext;
}

export interface EngineRedispatch {
  ruleId: string;
  agentId: string | null;
}

export interface EngineAssign {
  target: AssignmentTarget;
  actorId: string;
  actorKind: ActorKind;
  agentId: string | null;
  executionProfileId: string | null;
  ruleId: string;
  createdByActorId: string | null;
  createdByUserId: string | null;
}

export interface EngineNotification {
  ruleId: string;
  text: string;
  targetActorIds: string[];
}

export interface EngineWake {
  agentId: string;
}

export type SkipReason = RuleSkipReason;

export interface SkippedRule {
  ruleId: string;
  reason: SkipReason;
  reasonCode?: IssueInactiveReason;
}

export type EngineStopReason = 'cascade-cap' | 'status-repeat';

export interface EngineStop {
  reason: EngineStopReason;
  statusKey: string;
}

export interface EngineOutcome {
  finalStatusKey: string;
  assigns: EngineAssign[];
  unassign: boolean;
  addLabelIds: string[];
  removeLabelIds: string[];
  notifications: EngineNotification[];
  wakes: EngineWake[];
  redispatches: EngineRedispatch[];
  matchedRuleIds: string[];
  skippedRules: SkippedRule[];
  stop: EngineStop | null;
  stopped: boolean;
}

export interface RunRulesInput {
  rules: BoardRuleRecord[];
  event: RuleEvent | RuleEvent[];
  issue: EngineIssue;
  refs: EngineRefs;
}
