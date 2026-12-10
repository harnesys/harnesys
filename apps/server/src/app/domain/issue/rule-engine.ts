import type {
  AssignAction,
  RedispatchAction,
  RuleAction,
  RuleNotifyAction,
  RuleTrigger,
  SetStatusAction,
  WakeAgentAction,
} from '@harnesys/contracts';
import type { BoardRuleRecord } from './board.ts';
import { evaluateConditions } from './rule-engine.conditions.ts';
import {
  type EngineAssign,
  type EngineIssue,
  type EngineNotification,
  type EngineOutcome,
  type EngineRedispatch,
  type EngineRefs,
  type EngineStop,
  type EngineWake,
  MAX_CASCADE_TRANSITIONS,
  type RuleEvent,
  type RunRulesInput,
  type SkippedRule,
  type SkipReason,
} from './rule-engine.types.ts';
import { orderRules } from './rule-order.ts';

interface EngineContext {
  state: EngineState;
  issue: EngineIssue;
  refs: EngineRefs;
  queue: RuleEvent[];
}

interface EngineState {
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

export type {
  EngineAssign,
  EngineIssue,
  EngineNotification,
  EngineOutcome,
  EngineRedispatch,
  EngineRefs,
  EngineStop,
  EngineStopReason,
  EngineWake,
  RuleAttemptsContext,
  RuleEvent,
  RunRulesInput,
  SkippedRule,
  SkipReason,
} from './rule-engine.types.ts';
export { MAX_CASCADE_TRANSITIONS };

export function triggerMatches(trigger: RuleTrigger, event: RuleEvent): boolean {
  if (trigger.type === 'issue_created') {
    return event.type === 'issue_created';
  }
  if (trigger.type === 'run_settled') {
    return event.type === 'run_settled' && trigger.outcomes.includes(event.outcome);
  }
  return event.type === 'status_entered' && trigger.statusKey === event.statusKey;
}

export function runRules(input: RunRulesInput): EngineOutcome {
  const events = Array.isArray(input.event) ? input.event : [input.event];
  const state = createState(input, events);
  const { active, skipped } = orderRules(input.rules);
  state.skippedRules.push(...skipped);
  const queue: RuleEvent[] = [...events];
  const context: EngineContext = { state, issue: input.issue, refs: input.refs, queue };
  while (queue.length > 0 && !state.stopped) {
    const event = queue.shift() as RuleEvent;
    for (const rule of active) {
      applyRule(context, rule, event);
      if (state.stopped) {
        break;
      }
    }
  }
  return {
    finalStatusKey: state.finalStatusKey,
    assigns: state.assigns,
    unassign: state.unassign,
    addLabelIds: state.addLabelIds,
    removeLabelIds: state.removeLabelIds,
    notifications: state.notifications,
    wakes: state.wakes,
    redispatches: state.redispatches,
    matchedRuleIds: state.matchedRuleIds,
    skippedRules: state.skippedRules,
    stop: state.stop,
    stopped: state.stopped,
  };
}

export { evaluateConditions } from './rule-engine.conditions.ts';
export { type OrderedRules, orderRules } from './rule-order.ts';

function createState(input: RunRulesInput, events: RuleEvent[]): EngineState {
  const visited = new Set<string>([input.issue.statusKey]);
  for (const event of events) {
    if (event.type === 'status_entered') {
      visited.add(event.statusKey);
    }
  }
  return {
    finalStatusKey: entryStatusKey(events, input.issue.statusKey),
    assigns: [],
    unassign: false,
    addLabelIds: [],
    removeLabelIds: [],
    notifications: [],
    wakes: [],
    redispatches: [],
    matchedRuleIds: [],
    skippedRules: [],
    visited,
    transitions: 0,
    stop: null,
    stopped: false,
  };
}

function entryStatusKey(events: RuleEvent[], fallback: string): string {
  const entered = events.find((event) => event.type === 'status_entered');
  return entered ? entered.statusKey : fallback;
}

function applyRule(context: EngineContext, rule: BoardRuleRecord, event: RuleEvent): void {
  if (!triggerMatches(rule.trigger, event)) {
    return;
  }
  const conditions = evaluateConditions(rule.conditions, context.issue, context.refs, rule.id);
  if (conditions === 'dead-ref') {
    markSkipped(context.state, rule.id, 'dead-ref');
    return;
  }
  if (conditions !== 'matched') {
    return;
  }
  if (!context.state.matchedRuleIds.includes(rule.id)) {
    context.state.matchedRuleIds.push(rule.id);
  }
  for (const action of rule.actions) {
    applyAction(context, rule, action);
    if (context.state.stopped) {
      return;
    }
  }
}

function applyAction(context: EngineContext, rule: BoardRuleRecord, action: RuleAction): void {
  switch (action.type) {
    case 'assign':
      applyAssign(context, rule, action);
      return;
    case 'unassign':
      applyUnassign(context.state, rule.id);
      return;
    case 'add_label':
    case 'remove_label': {
      if (!context.refs.labelExists(action.labelId)) {
        markSkipped(context.state, rule.id, 'dead-ref');
        return;
      }
      if (action.type === 'add_label') {
        applyAddLabel(context.state, action.labelId);
      } else {
        applyRemoveLabel(context.state, action.labelId);
      }
      return;
    }
    case 'notify':
      applyNotify(context, rule, action);
      return;
    case 'wake_agent':
      applyWake(context, rule, action);
      return;
    case 'redispatch':
      applyRedispatch(context, rule, action);
      return;
    case 'stop':
      context.state.stopped = true;
      return;
    case 'set_status':
      applyStatus(context, rule, action);
      return;
  }
}

function assignmentDecided(state: EngineState): boolean {
  return state.assigns.length > 0 || state.unassign;
}

function applyAssign(context: EngineContext, rule: BoardRuleRecord, action: AssignAction): void {
  const { state, refs, issue } = context;
  if (assignmentDecided(state)) {
    markSkipped(state, rule.id, 'assignment-taken');
    return;
  }
  const resolved = refs.resolveAssignTarget(action.target, issue.assigneeActorId);
  if (resolved.actor === null) {
    markSkipped(state, rule.id, resolved.reason ?? 'unresolved-target');
    return;
  }
  state.assigns.push({
    target: action.target,
    actorId: resolved.actor.id,
    actorKind: resolved.actor.kind,
    agentId: resolved.actor.kind === 'agent' ? resolved.actor.refId : null,
    executionProfileId: action.executionProfileId ?? null,
    ruleId: rule.id,
    createdByActorId: refs.authorActorId(rule),
    createdByUserId: rule.createdByUserId,
  });
}

function applyUnassign(state: EngineState, ruleId: string): void {
  if (assignmentDecided(state)) {
    markSkipped(state, ruleId, 'assignment-taken');
    return;
  }
  state.unassign = true;
}

function applyAddLabel(state: EngineState, labelId: string): void {
  state.removeLabelIds = state.removeLabelIds.filter((id) => id !== labelId);
  if (!state.addLabelIds.includes(labelId)) {
    state.addLabelIds.push(labelId);
  }
}

function applyRemoveLabel(state: EngineState, labelId: string): void {
  state.addLabelIds = state.addLabelIds.filter((id) => id !== labelId);
  if (!state.removeLabelIds.includes(labelId)) {
    state.removeLabelIds.push(labelId);
  }
}

function applyNotify(
  context: EngineContext,
  rule: BoardRuleRecord,
  action: RuleNotifyAction,
): void {
  const { state, refs, issue } = context;
  const targetActorIds: string[] = [];
  let reason: SkipReason | null = null;
  for (const target of action.targets) {
    const resolved = refs.resolveNotifyTargets(target, {
      assigneeActorId: issue.assigneeActorId,
      authorActorId: refs.authorActorId(rule),
    });
    if (resolved.actors.length === 0) {
      reason ??= resolved.reason ?? 'unresolved-target';
      continue;
    }
    for (const actor of resolved.actors) {
      if (!targetActorIds.includes(actor.id)) {
        targetActorIds.push(actor.id);
      }
    }
  }
  if (targetActorIds.length === 0) {
    markSkipped(state, rule.id, reason ?? 'unresolved-target');
    return;
  }
  state.notifications.push({ ruleId: rule.id, text: action.text, targetActorIds });
}

function applyWake(context: EngineContext, rule: BoardRuleRecord, action: WakeAgentAction): void {
  const { state, refs } = context;
  if (!refs.agentExists(action.agentId)) {
    markSkipped(state, rule.id, 'dead-ref');
    return;
  }
  if (!state.wakes.some((wake) => wake.agentId === action.agentId)) {
    state.wakes.push({ agentId: action.agentId });
  }
}

function applyRedispatch(
  context: EngineContext,
  rule: BoardRuleRecord,
  action: RedispatchAction,
): void {
  const { state, refs } = context;
  if (action.agentId !== undefined && !refs.agentExists(action.agentId)) {
    markSkipped(state, rule.id, 'dead-ref');
    return;
  }
  const agentId = action.agentId ?? null;
  if (!state.redispatches.some((entry) => entry.ruleId === rule.id && entry.agentId === agentId)) {
    state.redispatches.push({ ruleId: rule.id, agentId });
  }
}

function applyStatus(context: EngineContext, rule: BoardRuleRecord, action: SetStatusAction): void {
  const { state, refs, queue } = context;
  if (!refs.statusExists(action.statusKey)) {
    markSkipped(state, rule.id, 'dead-ref');
    return;
  }
  if (state.stop !== null) {
    return;
  }
  if (state.transitions >= MAX_CASCADE_TRANSITIONS) {
    state.stop = { reason: 'cascade-cap', statusKey: action.statusKey };
    return;
  }
  if (state.visited.has(action.statusKey)) {
    state.stop = { reason: 'status-repeat', statusKey: action.statusKey };
    return;
  }
  state.transitions += 1;
  state.finalStatusKey = action.statusKey;
  state.visited.add(action.statusKey);
  queue.push({ type: 'status_entered', statusKey: action.statusKey });
}

function markSkipped(state: EngineState, ruleId: string, reason: SkipReason): void {
  const known = state.skippedRules.some(
    (entry) => entry.ruleId === ruleId && entry.reason === reason,
  );
  if (!known) {
    state.skippedRules.push({ ruleId, reason });
  }
}
