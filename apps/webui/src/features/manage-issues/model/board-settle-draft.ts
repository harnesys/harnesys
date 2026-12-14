import type { BoardFlowNode, BoardRule, RuleTrigger, RunSettledOutcome } from '@harnesys/contracts';
import type { BoardStatus } from '@harnesys/studio-shared';
import { sortedStatuses } from './board-columns';

type SettleTrigger = Extract<RuleTrigger, { type: 'run_settled' }>;
export type SettleOutcome = RunSettledOutcome;

export function defaultSettleTarget(node: BoardFlowNode, statuses: BoardStatus[]): string | null {
  const ordered = sortedStatuses(statuses);
  const index = ordered.findIndex((status) => status.key === node.statusKey);
  const next = ordered[index + 1] ?? ordered.find((status) => status.key !== node.statusKey);
  return next?.key ?? null;
}

export function settleRulesFor(
  node: BoardFlowNode,
  outcome: SettleOutcome,
  rules: BoardRule[],
): BoardRule[] {
  return rules.filter(
    (rule) =>
      rule.trigger.type === 'run_settled' &&
      rule.trigger.statusKey === node.statusKey &&
      rule.trigger.outcomes.includes(outcome),
  );
}

function setStatusTargetOf(rule: BoardRule): string | null {
  const action = rule.actions.find((entry) => entry.type === 'set_status');
  return action?.type === 'set_status' ? action.statusKey : null;
}

function settleTriggerFor(
  existing: BoardRule[],
  statusKey: string,
  outcomes: SettleOutcome[],
): SettleTrigger {
  const unfiltered = existing.find(
    (rule) =>
      rule.trigger.type === 'run_settled' &&
      rule.trigger.verdicts === undefined &&
      rule.trigger.noVerdict !== true,
  );
  if (unfiltered !== undefined) {
    return { type: 'run_settled', statusKey, outcomes };
  }
  if (existing.length > 0) {
    return { type: 'run_settled', statusKey, outcomes, noVerdict: true };
  }
  return { type: 'run_settled', statusKey, outcomes };
}

export function defaultSettleOutcomes(node: BoardFlowNode): SettleOutcome[] {
  const uncovered = node.outcomes
    .filter((entry) => entry.ruleIds.length === 0)
    .map((entry) => entry.outcome);
  return uncovered.length > 0 ? uncovered : ['completed'];
}

export function settleDraft(input: {
  node: BoardFlowNode;
  outcomes: SettleOutcome[];
  rules: BoardRule[];
  statuses: BoardStatus[];
}): { target: string | null; trigger: SettleTrigger } {
  const { node, outcomes, rules, statuses } = input;
  const existingById = new Map<string, BoardRule>();
  for (const outcome of outcomes) {
    for (const rule of settleRulesFor(node, outcome, rules)) {
      existingById.set(rule.id, rule);
    }
  }
  const existing = [...existingById.values()];
  const ownTargets = existing.flatMap((entry) => {
    const target = setStatusTargetOf(entry);
    return target === null ? [] : [target];
  });
  const sharedTarget =
    ownTargets.length > 0 && new Set(ownTargets).size === 1 ? ownTargets[0] : null;
  const target = sharedTarget ?? defaultSettleTarget(node, statuses);
  const trigger = settleTriggerFor(existing, node.statusKey, outcomes);
  return { target, trigger };
}
