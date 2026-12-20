import type { RuleTrigger } from '@harnesys/contracts';

interface RuleStatusActionRef {
  type: string;
  statusKey?: string;
}

interface RuleStatusRefInput {
  trigger: RuleTrigger;
  actions: readonly RuleStatusActionRef[];
}

type RuleStatusRefSource = 'trigger' | 'action';

interface UnknownRuleStatusRef {
  source: RuleStatusRefSource;
  statusKey: string;
}

export function unknownRuleStatusRef(
  statusKeys: ReadonlySet<string>,
  rule: RuleStatusRefInput,
): UnknownRuleStatusRef | null {
  const trigger =
    rule.trigger.type === 'status_entered' ||
    rule.trigger.type === 'run_settled' ||
    rule.trigger.type === 'script_settled' ||
    rule.trigger.type === 'workflow_settled'
      ? rule.trigger
      : null;
  if (trigger?.statusKey !== undefined && !statusKeys.has(trigger.statusKey)) {
    return { source: 'trigger', statusKey: trigger.statusKey };
  }
  for (const action of rule.actions) {
    if (
      action.type === 'set_status' &&
      action.statusKey !== undefined &&
      !statusKeys.has(action.statusKey)
    ) {
      return { source: 'action', statusKey: action.statusKey };
    }
  }
  return null;
}
