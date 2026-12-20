import type {
  BoardFlowEdge,
  BoardFlowScript,
  BoardFlowWarning,
  BoardFlowWorkflow,
  RuleAttemptsOp,
  RuleAttemptsScope,
} from '@harnesys/contracts';

export type BoardFlowSelection = { kind: 'node'; id: string } | { kind: 'edge'; id: string };

export type BoardFlowEdgeTone = 'success' | 'failure' | 'mixed';

export const GLOBAL_NODE_ID = '__global__';

export interface BoardFlowIssue {
  id: string;
  title: string;
  statusKey: string;
  archivedAt?: string | null;
}

const OUTCOME_SHORT: Record<string, string> = {
  completed: 'completed',
  failed: 'failed',
  'budget-exhausted': 'budget',
  cancelled: 'cancelled',
};

const ATTEMPTS_OP_SYMBOL: Record<RuleAttemptsOp, string> = {
  lt: '<',
  gte: '≥',
  eq: '=',
};

const ATTEMPTS_SCOPE_SHORT: Record<RuleAttemptsScope, string> = {
  status: 'status',
  assignee: 'assignee',
  rule: 'rule',
};

export function edgeKey(edge: BoardFlowEdge): string {
  return `${edge.ruleId}:${edge.toStatusKey ?? 'retry'}`;
}

export function flowEdgeEndpoints(edge: BoardFlowEdge): { source: string; target: string } {
  const source = edge.fromStatusKey ?? GLOBAL_NODE_ID;
  return { source, target: edge.toStatusKey ?? source };
}

export function flowEdgeHandleIds(edge: BoardFlowEdge): { source: string; target: string } {
  const key = edgeKey(edge);
  return { source: `${key}:out`, target: `${key}:in` };
}

export function warningTouchesRule(warning: BoardFlowWarning, ruleId: string): boolean {
  if ('ruleId' in warning && warning.ruleId === ruleId) {
    return true;
  }
  return 'ruleIds' in warning && warning.ruleIds.includes(ruleId);
}

export function warningTouchesStatus(warning: BoardFlowWarning, statusKey: string): boolean {
  if ('statusKey' in warning && warning.statusKey === statusKey) {
    return true;
  }
  return 'statusKeys' in warning && warning.statusKeys.includes(statusKey);
}

export function warningRuleIds(warning: BoardFlowWarning): string[] {
  if ('ruleIds' in warning) {
    return [...warning.ruleIds];
  }
  if ('ruleId' in warning) {
    return [warning.ruleId];
  }
  return [];
}

export function warningStatusKeys(warning: BoardFlowWarning): string[] {
  if ('statusKeys' in warning) {
    return [...warning.statusKeys];
  }
  if ('statusKey' in warning && warning.statusKey !== null) {
    return [warning.statusKey];
  }
  if (warning.kind === 'global-edge' && warning.toStatusKey !== null) {
    return [warning.toStatusKey];
  }
  return [];
}

export function scriptTouchesStatus(script: BoardFlowScript, statusKey: string): boolean {
  if (script.statusKey === statusKey) {
    return true;
  }
  return script.branches.some(
    (branch) => branch.fromStatusKey === statusKey || branch.toStatusKey === statusKey,
  );
}

export function scriptTouchesRule(script: BoardFlowScript, ruleId: string): boolean {
  if (script.ruleId === ruleId) {
    return true;
  }
  return script.branches.some((branch) => branch.ruleId === ruleId);
}

export function workflowTouchesStatus(workflow: BoardFlowWorkflow, statusKey: string): boolean {
  if (workflow.statusKey === statusKey) {
    return true;
  }
  return workflow.branches.some(
    (branch) => branch.fromStatusKey === statusKey || branch.toStatusKey === statusKey,
  );
}

export function workflowTouchesRule(workflow: BoardFlowWorkflow, ruleId: string): boolean {
  if (workflow.ruleId === ruleId) {
    return true;
  }
  return workflow.branches.some((branch) => branch.ruleId === ruleId);
}

export function edgeTone(edge: BoardFlowEdge): BoardFlowEdgeTone {
  const hasCompleted = edge.outcomes.includes('completed');
  const hasFailure = edge.outcomes.some((outcome) => outcome !== 'completed');
  if (hasCompleted && !hasFailure) {
    return 'success';
  }
  return hasCompleted ? 'mixed' : 'failure';
}

export function edgeLabel(edge: BoardFlowEdge): string {
  const parts: string[] = [];
  if (!edge.enabled) {
    parts.push('off');
  }
  parts.push(edge.outcomes.map((outcome) => OUTCOME_SHORT[outcome] ?? outcome).join(', '));
  if (edge.noVerdict) {
    parts.push('no verdict');
  } else if (edge.verdicts !== null) {
    parts.push(edge.verdicts.join('|'));
  }
  for (const condition of edge.conditions) {
    if (condition.type === 'attempts') {
      parts.push(
        `attempts(${ATTEMPTS_SCOPE_SHORT[condition.scope]}) ${ATTEMPTS_OP_SYMBOL[condition.op]} ${condition.value}`,
      );
    }
  }
  const otherConditions = edge.conditions.filter(
    (condition) => condition.type !== 'attempts',
  ).length;
  if (otherConditions > 0) {
    parts.push(`+${otherConditions} cond`);
  }
  if (edge.retry) {
    parts.push('retry in place');
  }
  return parts.join(' · ');
}
