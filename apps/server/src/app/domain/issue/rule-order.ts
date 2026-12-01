import type { BoardRuleRecord } from './board.ts';
import type { SkippedRule } from './rule-engine.types.ts';

export interface OrderedRules {
  active: BoardRuleRecord[];
  skipped: SkippedRule[];
}

export function orderRules(rules: BoardRuleRecord[]): OrderedRules {
  const ordered = [...rules].sort(compareRules);
  return {
    active: ordered.filter((rule) => rule.enabled),
    skipped: ordered
      .filter((rule) => !rule.enabled)
      .map((rule) => ({ ruleId: rule.id, reason: 'disabled' as const })),
  };
}

function compareRules(left: BoardRuleRecord, right: BoardRuleRecord): number {
  return (
    left.position - right.position ||
    left.createdAt.localeCompare(right.createdAt) ||
    left.id.localeCompare(right.id)
  );
}
