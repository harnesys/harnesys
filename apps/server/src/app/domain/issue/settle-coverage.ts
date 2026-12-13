import type { RuleAction, RunSettledOutcome } from '@harnesys/contracts';
import type { IssueBoardRecord } from './board.ts';
import type { IssueRecord } from './issue.ts';
import { type RuleEvent, triggerMatches } from './rule-engine.ts';

export type SettleCoverageKind = 'moved' | 'in-place' | 'dead-ref' | 'none';

export interface SettleCoverage {
  kind: SettleCoverageKind;
  ruleIds: string[];
  missingStatusKeys: string[];
}

export interface SettleCoverageInput {
  board: Pick<IssueBoardRecord, 'rules' | 'statuses'>;
  issue: Pick<IssueRecord, 'statusKey'>;
  outcome: RunSettledOutcome;
  verdict?: string | null;
}

export function settleCoverage(input: SettleCoverageInput): SettleCoverage {
  const event: RuleEvent = {
    type: 'run_settled',
    outcome: input.outcome,
    statusKey: input.issue.statusKey,
    ...(input.verdict == null ? {} : { verdict: input.verdict }),
  };
  const statusKeys = new Set(input.board.statuses.map((status) => status.key));
  const matched = input.board.rules.filter(
    (rule) =>
      rule.enabled && rule.trigger.type === 'run_settled' && triggerMatches(rule.trigger, event),
  );
  const moving = matched.filter((rule) =>
    setStatusKeys(rule.actions).some((key) => statusKeys.has(key)),
  );
  if (moving.length > 0) {
    return { kind: 'moved', ruleIds: moving.map((rule) => rule.id), missingStatusKeys: [] };
  }
  const broken = matched.filter((rule) =>
    setStatusKeys(rule.actions).some((key) => !statusKeys.has(key)),
  );
  if (broken.length > 0) {
    const missingStatusKeys: string[] = [];
    for (const key of broken.flatMap((rule) => setStatusKeys(rule.actions))) {
      if (!statusKeys.has(key) && !missingStatusKeys.includes(key)) {
        missingStatusKeys.push(key);
      }
    }
    return { kind: 'dead-ref', ruleIds: broken.map((rule) => rule.id), missingStatusKeys };
  }
  if (matched.length > 0) {
    return { kind: 'in-place', ruleIds: matched.map((rule) => rule.id), missingStatusKeys: [] };
  }
  return { kind: 'none', ruleIds: [], missingStatusKeys: [] };
}

function setStatusKeys(actions: readonly RuleAction[]): string[] {
  return actions.flatMap((action) => (action.type === 'set_status' ? [action.statusKey] : []));
}
