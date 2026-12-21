import { applyRule } from './rule-engine.actions.ts';
import type {
  EngineContext,
  EngineOutcome,
  EngineState,
  RuleEvent,
  RunRulesInput,
} from './rule-engine.types.ts';
import { orderRules } from './rule-order.ts';

export { triggerMatches } from './rule-engine.match.ts';
export type {
  EngineAssign,
  EngineIssue,
  EngineNotification,
  EngineOutcome,
  EngineRedispatch,
  EngineRefs,
  EngineScriptRun,
  EngineStop,
  EngineStopReason,
  EngineWake,
  EngineWorkflowRun,
  RuleAttemptsContext,
  RuleEvent,
  RunRulesInput,
  SkippedRule,
  SkipReason,
  TriggerMatchOptions,
} from './rule-engine.types.ts';
export { MAX_CASCADE_TRANSITIONS } from './rule-engine.types.ts';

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
    scriptRuns: state.scriptRuns,
    workflowRuns: state.workflowRuns,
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
    scriptRuns: [],
    workflowRuns: [],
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
