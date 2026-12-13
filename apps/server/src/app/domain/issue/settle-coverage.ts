import type { RunSettledOutcome } from '@harnesys/contracts';
import type { IssueBoardRecord } from './board.ts';
import type { IssueRecord } from './issue.ts';
import { type RuleEvent, triggerMatches } from './rule-engine.ts';

export interface SettleCoverageInput {
  board: Pick<IssueBoardRecord, 'rules'>;
  issue: Pick<IssueRecord, 'statusKey'>;
  outcome: RunSettledOutcome;
  verdict?: string | null;
}

export function settleTriggerCovers(input: SettleCoverageInput): boolean {
  const event: RuleEvent = {
    type: 'run_settled',
    outcome: input.outcome,
    statusKey: input.issue.statusKey,
    ...(input.verdict == null ? {} : { verdict: input.verdict }),
  };
  return input.board.rules.some(
    (rule) =>
      rule.enabled && rule.trigger.type === 'run_settled' && triggerMatches(rule.trigger, event),
  );
}
