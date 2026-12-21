import {
  DEFAULT_WORKFLOW_LIMITS,
  type WorkflowEstimate,
  type WorkflowNode,
  type WorkflowPreflightAgent,
  type WorkflowPreflightResponse,
  WorkflowPreflightResponseSchema,
  type WorkflowPreflightScript,
  type WorkflowPreflightWarning,
  type WorkflowSpec,
  type WorkflowValidationSeverity,
} from '@harnesys/contracts';

const LARGE_FANOUT_WARNING_THRESHOLD = 100;
const LARGE_RUN_STEPS_WARNING_THRESHOLD = 500;
const LARGE_LOOP_WARNING_THRESHOLD = 100;

export function exactEstimate(value: number): WorkflowEstimate {
  return { kind: 'exact', value };
}

export function rangeEstimate(min: number, max: number | null): WorkflowEstimate {
  return { kind: 'range', min, max: max !== null && max < min ? min : max };
}

export function unknownEstimate(): WorkflowEstimate {
  return { kind: 'unknown' };
}

export function addEstimates(left: WorkflowEstimate, right: WorkflowEstimate): WorkflowEstimate {
  if (left.kind === 'exact' && right.kind === 'exact') {
    return exactEstimate(left.value + right.value);
  }
  if (left.kind === 'unknown' || right.kind === 'unknown') {
    return unknownEstimate();
  }
  const leftRange = left.kind === 'exact' ? { min: left.value, max: left.value } : left;
  const rightRange = right.kind === 'exact' ? { min: right.value, max: right.value } : right;
  return rangeEstimate(
    leftRange.min + rightRange.min,
    leftRange.max === null || rightRange.max === null ? null : leftRange.max + rightRange.max,
  );
}

export function multiplyEstimates(
  left: WorkflowEstimate,
  right: WorkflowEstimate,
): WorkflowEstimate {
  if (left.kind === 'exact' && right.kind === 'exact') {
    return exactEstimate(left.value * right.value);
  }
  if (left.kind === 'unknown' || right.kind === 'unknown') {
    return unknownEstimate();
  }
  const leftRange = left.kind === 'exact' ? { min: left.value, max: left.value } : left;
  const rightRange = right.kind === 'exact' ? { min: right.value, max: right.value } : right;
  const max =
    leftRange.max === null || rightRange.max === null ? null : leftRange.max * rightRange.max;
  return rangeEstimate(leftRange.min * rightRange.min, max);
}

function maxValueOf(estimate: WorkflowEstimate): number | null {
  if (estimate.kind === 'unknown') {
    return null;
  }
  if (estimate.kind === 'exact') {
    return estimate.value;
  }
  return estimate.max;
}

function minValueOf(estimate: WorkflowEstimate): number | null {
  if (estimate.kind === 'unknown') {
    return null;
  }
  if (estimate.kind === 'exact') {
    return estimate.value;
  }
  return estimate.min;
}

interface AgentAccumulator {
  nodeIds: Set<string>;
  calls: WorkflowEstimate;
}

interface PreflightState {
  inputs: Record<string, unknown>;
  steps: WorkflowEstimate;
  agentCalls: WorkflowEstimate;
  agents: Map<string, AgentAccumulator>;
  scripts: Map<string, WorkflowPreflightScript>;
  warnings: WorkflowPreflightWarning[];
  hasSubflow: boolean;
  usesDecision: boolean;
}

function readInputArray(expr: string, inputs: Record<string, unknown>): unknown[] | null {
  const pattern = /^inputs(?:\s*\.\s*([A-Za-z_][A-Za-z0-9_]*)|\[\s*(['"])([^'"]+)\2\s*\])$/;
  const match = pattern.exec(expr.trim());
  if (match === null) {
    return null;
  }
  const key = match[1] ?? match[3];
  if (key === undefined) {
    return null;
  }
  const value = inputs[key];
  return Array.isArray(value) ? value : null;
}

type WarningInput = Omit<WorkflowPreflightWarning, 'severity'> & {
  severity?: WorkflowValidationSeverity;
};

function addWarning(state: PreflightState, warning: WarningInput): void {
  state.warnings.push({ severity: 'warning', ...warning });
}

function estimateForeachItems(
  nodeId: string,
  items: string,
  maxItems: number,
  state: PreflightState,
): WorkflowEstimate {
  const known = readInputArray(items, state.inputs);
  if (known !== null) {
    const count = known.length;
    if (count > maxItems) {
      addWarning(state, {
        code: 'foreach_items_exceed_max',
        message: `foreach "${nodeId}" has ${count} items; maxItems is ${maxItems}`,
        severity: 'error',
        nodeId,
      });
    }
    if (count > LARGE_FANOUT_WARNING_THRESHOLD) {
      addWarning(state, {
        code: 'large_fanout',
        message: `foreach "${nodeId}" expands ${count} items`,
        nodeId,
      });
    }
    return exactEstimate(count);
  }
  addWarning(state, {
    code: 'dynamic_fanout',
    message: `foreach "${nodeId}" items is dynamic; estimating 0..${maxItems} items`,
    nodeId,
  });
  if (maxItems > LARGE_FANOUT_WARNING_THRESHOLD) {
    addWarning(state, {
      code: 'large_fanout',
      message: `foreach "${nodeId}" may expand up to ${maxItems} items`,
      nodeId,
    });
  }
  return rangeEstimate(0, maxItems);
}

function recordAgent(
  state: PreflightState,
  agentId: string,
  nodeId: string,
  multiplicity: WorkflowEstimate,
): void {
  const existing = state.agents.get(agentId) ?? {
    nodeIds: new Set<string>(),
    calls: exactEstimate(0),
  };
  existing.nodeIds.add(nodeId);
  existing.calls = addEstimates(existing.calls, multiplicity);
  state.agents.set(agentId, existing);
  state.agentCalls = addEstimates(state.agentCalls, multiplicity);
}

function visitForeachNode(
  node: WorkflowNode & { type: 'foreach' },
  multiplicity: WorkflowEstimate,
  state: PreflightState,
): void {
  const itemCount = estimateForeachItems(node.id, node.items, node.maxItems, state);
  visitGraph(node.body.nodes, multiplyEstimates(multiplicity, itemCount), state);
}

function visitLoopNode(
  node: WorkflowNode & { type: 'loop' },
  multiplicity: WorkflowEstimate,
  state: PreflightState,
): void {
  if (node.maxIterations > LARGE_LOOP_WARNING_THRESHOLD) {
    addWarning(state, {
      code: 'large_loop',
      message: `loop "${node.id}" may run up to ${node.maxIterations} iterations`,
      nodeId: node.id,
    });
  }
  visitGraph(
    node.body.nodes,
    multiplyEstimates(multiplicity, rangeEstimate(1, node.maxIterations)),
    state,
  );
}

function visitNode(
  node: WorkflowNode,
  multiplicity: WorkflowEstimate,
  state: PreflightState,
): void {
  state.steps = addEstimates(state.steps, multiplicity);
  switch (node.type) {
    case 'agent':
      recordAgent(state, node.agentId, node.id, multiplicity);
      break;
    case 'decision':
      state.usesDecision = true;
      if (node.model === undefined) {
        addWarning(state, {
          code: 'decision_model_default',
          message: `decision "${node.id}" does not set model; the org default or first available decision model will be used`,
          nodeId: node.id,
        });
      }
      break;
    case 'script':
      if (!state.scripts.has(node.id)) {
        state.scripts.set(node.id, {
          nodeId: node.id,
          command: node.command,
          timeoutS: node.timeoutS,
        });
      }
      break;
    case 'foreach':
      visitForeachNode(node, multiplicity, state);
      break;
    case 'loop':
      visitLoopNode(node, multiplicity, state);
      break;
    case 'parallel':
      for (const branch of node.branches) {
        visitGraph(branch.graph.nodes, multiplicity, state);
      }
      break;
    case 'subflow':
      state.hasSubflow = true;
      addWarning(state, {
        code: 'subflow_expansion_unknown',
        message: `subflow "${node.id}" is not expanded into static estimates`,
        nodeId: node.id,
      });
      break;
    default:
      break;
  }
}

function visitGraph(
  nodes: readonly WorkflowNode[],
  multiplicity: WorkflowEstimate,
  state: PreflightState,
): void {
  for (const node of nodes) {
    visitNode(node, multiplicity, state);
  }
}

function appendLimitWarnings(state: PreflightState): void {
  const stepMax = maxValueOf(state.steps);
  if (stepMax === null || stepMax > LARGE_RUN_STEPS_WARNING_THRESHOLD) {
    addWarning(state, {
      code: 'large_run',
      message:
        stepMax === null
          ? 'workflow step count is not statically bounded'
          : `workflow may execute up to ${stepMax} steps`,
    });
  }
  const agentMax = maxValueOf(state.agentCalls);
  const limit = DEFAULT_WORKFLOW_LIMITS.maxAgentCalls;
  if (agentMax === null) {
    addWarning(state, {
      code: 'agent_calls_unbounded',
      message: `agent call count is not statically bounded; the limit is ${limit}`,
    });
  } else if (agentMax > limit) {
    addWarning(state, {
      code: 'agent_calls_exceed_limit',
      message: `workflow may issue up to ${agentMax} agent calls; the limit is ${limit}`,
      severity: 'error',
    });
  }
}

function agentListOf(state: PreflightState): WorkflowPreflightAgent[] {
  return [...state.agents.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([agentId, entry]) => ({
      agentId,
      nodeIds: [...entry.nodeIds].sort(),
      calls: entry.calls,
    }));
}

function costEstimateFor(state: PreflightState): WorkflowEstimate {
  if (state.agents.size === 0 && !state.hasSubflow && !state.usesDecision) {
    return exactEstimate(0);
  }
  if (state.hasSubflow || state.usesDecision) {
    return unknownEstimate();
  }
  const minAgentCalls = minValueOf(state.agentCalls) ?? 0;
  return minAgentCalls === 0 ? rangeEstimate(0, null) : unknownEstimate();
}

export function buildWorkflowPreflight(
  spec: WorkflowSpec,
  inputs: Record<string, unknown> = {},
): WorkflowPreflightResponse {
  const state: PreflightState = {
    inputs,
    steps: exactEstimate(0),
    agentCalls: exactEstimate(0),
    agents: new Map(),
    scripts: new Map(),
    warnings: [],
    hasSubflow: false,
    usesDecision: false,
  };
  visitGraph(spec.graph.nodes, exactEstimate(1), state);
  appendLimitWarnings(state);
  const costUsd = costEstimateFor(state);
  if (state.usesDecision) {
    addWarning(state, {
      code: 'cost_estimate_unknown',
      message: 'cost estimate is unknown because decision model token usage is not statically known',
    });
  } else if (state.agents.size > 0) {
    addWarning(state, {
      code: 'cost_estimate_unknown',
      message: 'agent step cost is not statically known without model pricing',
    });
  }
  const response: WorkflowPreflightResponse = {
    phases: spec.phases,
    steps: state.steps,
    agentCalls: state.agentCalls,
    costUsd,
    agents: agentListOf(state),
    scripts: [...state.scripts.values()].sort((left, right) =>
      left.nodeId.localeCompare(right.nodeId),
    ),
    warnings: state.warnings,
    limits: DEFAULT_WORKFLOW_LIMITS,
    confirmationRequired: true,
  };
  return WorkflowPreflightResponseSchema.parse(response);
}
