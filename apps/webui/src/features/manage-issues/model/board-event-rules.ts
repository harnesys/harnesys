import type { BoardRuleRecord } from '@harnesys/studio-shared';

export type BoardEventTriggerKind =
  | 'issue_created'
  | 'run_settled'
  | 'script_settled'
  | 'workflow_settled';

export interface BoardEventRule {
  rule: BoardRuleRecord;
  triggerKind: BoardEventTriggerKind;
}

export function buildBoardEventRules(rules: BoardRuleRecord[]): BoardEventRule[] {
  return [...rules]
    .sort((a, b) => a.position - b.position)
    .flatMap((rule) => {
      if (!rule.enabled || rule.trigger.type === 'status_entered') {
        return [];
      }
      const triggerKind: BoardEventTriggerKind = rule.trigger.type;
      return [{ rule, triggerKind }];
    });
}
