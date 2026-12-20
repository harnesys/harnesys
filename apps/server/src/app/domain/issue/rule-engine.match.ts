import type { RuleTrigger } from '@harnesys/contracts';
import type { RuleEvent, TriggerMatchOptions } from './rule-engine.types.ts';

type RunSettledTrigger = Extract<RuleTrigger, { type: 'run_settled' }>;
type RunSettledEvent = Extract<RuleEvent, { type: 'run_settled' }>;
type ScriptSettledTrigger = Extract<RuleTrigger, { type: 'script_settled' }>;
type ScriptSettledEvent = Extract<RuleEvent, { type: 'script_settled' }>;
type WorkflowSettledTrigger = Extract<RuleTrigger, { type: 'workflow_settled' }>;
type WorkflowSettledEvent = Extract<RuleEvent, { type: 'workflow_settled' }>;

function matchesSettledVerdict(
  trigger: { verdicts?: string[]; noVerdict?: boolean },
  verdict: string | undefined,
  ignoreVerdicts: boolean,
): boolean {
  if (trigger.noVerdict === true) {
    return verdict === undefined;
  }
  if (ignoreVerdicts || trigger.verdicts === undefined) {
    return true;
  }
  return verdict !== undefined && trigger.verdicts.includes(verdict);
}

function matchesRunSettled(
  trigger: RunSettledTrigger,
  event: RunSettledEvent,
  options: TriggerMatchOptions,
): boolean {
  if (!trigger.outcomes.includes(event.outcome)) {
    return false;
  }
  if (trigger.statusKey !== undefined && trigger.statusKey !== event.statusKey) {
    return false;
  }
  return matchesSettledVerdict(trigger, event.verdict, options.ignoreVerdicts === true);
}

function matchesScriptSettled(
  trigger: ScriptSettledTrigger,
  event: ScriptSettledEvent,
  options: TriggerMatchOptions,
): boolean {
  if (trigger.step !== event.step || !trigger.outcomes.includes(event.outcome)) {
    return false;
  }
  if (trigger.statusKey !== undefined && trigger.statusKey !== event.statusKey) {
    return false;
  }
  return matchesSettledVerdict(trigger, event.verdict, options.ignoreVerdicts === true);
}

function matchesWorkflowSettled(
  trigger: WorkflowSettledTrigger,
  event: WorkflowSettledEvent,
  options: TriggerMatchOptions,
): boolean {
  if (trigger.step !== event.step || !trigger.outcomes.includes(event.outcome)) {
    return false;
  }
  if (trigger.statusKey !== undefined && trigger.statusKey !== event.statusKey) {
    return false;
  }
  return matchesSettledVerdict(trigger, event.verdict, options.ignoreVerdicts === true);
}

export function triggerMatches(
  trigger: RuleTrigger,
  event: RuleEvent,
  options: TriggerMatchOptions = {},
): boolean {
  switch (trigger.type) {
    case 'issue_created':
      return event.type === 'issue_created';
    case 'status_entered':
      return event.type === 'status_entered' && trigger.statusKey === event.statusKey;
    case 'run_settled':
      return event.type === 'run_settled' && matchesRunSettled(trigger, event, options);
    case 'script_settled':
      return event.type === 'script_settled' && matchesScriptSettled(trigger, event, options);
    case 'workflow_settled':
      return event.type === 'workflow_settled' && matchesWorkflowSettled(trigger, event, options);
  }
}
