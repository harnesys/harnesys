import type {
  AssignmentTarget,
  BoardFlowEdge,
  BoardFlowOutcomeCoverage,
  BoardRule,
  RuleAction,
  RunSettledTrigger,
} from '@harnesys/contracts';
import { RUN_SETTLED_OUTCOMES } from '@harnesys/contracts';

export interface FlowEdgeSource {
  rule: BoardRule;
  trigger: RunSettledTrigger;
}

export function assignTargetOf(actions: RuleAction[]): AssignmentTarget | null {
  for (const action of actions) {
    if (action.type === 'assign') {
      return action.target;
    }
  }
  return null;
}

export function setStatusTargets(actions: RuleAction[]): string[] {
  return actions.flatMap((action) => (action.type === 'set_status' ? [action.statusKey] : []));
}

export function edgesOf(source: FlowEdgeSource): BoardFlowEdge[] {
  const assignTarget = assignTargetOf(source.rule.actions);
  const targets = setStatusTargets(source.rule.actions);
  const base = {
    kind: 'run_settled' as const,
    fromStatusKey: source.trigger.statusKey ?? null,
    outcomes: source.trigger.outcomes,
    verdicts: source.trigger.verdicts ?? null,
    noVerdict: source.trigger.noVerdict === true,
    assignTarget,
    conditions: source.rule.conditions,
    ruleId: source.rule.id,
    enabled: source.rule.enabled,
  };
  if (targets.length === 0) {
    return assignTarget === null ? [] : [{ ...base, toStatusKey: null, retry: true }];
  }
  return targets.map((toStatusKey) => ({ ...base, toStatusKey, retry: false }));
}

export function outcomeCoverage(
  statusKey: string,
  edges: BoardFlowEdge[],
): BoardFlowOutcomeCoverage[] {
  const applicable = edges.filter(
    (edge) => edge.enabled && (edge.fromStatusKey === statusKey || edge.fromStatusKey === null),
  );
  return RUN_SETTLED_OUTCOMES.map((outcome) => {
    const matching = applicable.filter((edge) => edge.outcomes.includes(outcome));
    return {
      outcome,
      ruleIds: [...new Set(matching.map((edge) => edge.ruleId))],
      unfiltered: matching.some((edge) => !edge.noVerdict && edge.verdicts === null),
      noVerdict: matching.some((edge) => edge.noVerdict),
      verdicts: [...new Set(matching.flatMap((edge) => edge.verdicts ?? []))].sort(),
    };
  });
}
