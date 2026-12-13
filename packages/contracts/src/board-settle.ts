import type { BoardRule } from './boards.ts';

export type SettleRuleShape = Pick<BoardRule, 'enabled' | 'trigger' | 'actions'>;

export function declaresSettledTransitions(rules: readonly SettleRuleShape[]): boolean {
  return rules.some(
    (rule) =>
      rule.enabled &&
      rule.trigger.type === 'run_settled' &&
      rule.actions.some((action) => action.type === 'set_status'),
  );
}
