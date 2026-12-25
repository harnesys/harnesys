import type {
  WorkflowEstimate,
  WorkflowLimits,
  WorkflowNode,
  WorkflowNodeType,
  WorkflowPreflightScript,
  WorkflowPreflightWarning,
} from '@harnesys/contracts';
import type { CompiledWorkflowGraph, CompiledWorkflowPlan } from './compile.ts';
import { createExpressionContext } from './context.ts';
import { parseLiteralArrayLength } from './literal-array.ts';
import { nodePathKey, parallelBranchPathKey } from './paths.ts';
import { parseReferencePath, resolveReferencePath } from './references.ts';
import { WORKFLOW_PREFLIGHT_WARNING_CODES } from './types.ts';

export interface Multiplicity {
  min: number;
  max: number;
}

export interface WorkflowDryRunStep {
  nodeId: string;
  nodeType: WorkflowNodeType;
  pathTemplate: string;
  depth: number;
  phase?: string;
  executions: WorkflowEstimate;
}

export interface EstimateState {
  steps: Multiplicity;
  agentCalls: Multiplicity;
  /** Decision-model calls counted as ordinary steps, not agent calls. */
  decisionCalls: Multiplicity;
  /** One-shot LLM calls counted as ordinary steps, not agent calls. */
  llmCalls: Multiplicity;
  drySteps: WorkflowDryRunStep[];
  agents: Map<string, { nodeIds: Set<string>; calls: Multiplicity }>;
  scripts: Map<string, WorkflowPreflightScript>;
  warnings: WorkflowPreflightWarning[];
  limits: WorkflowLimits;
  inputs: Record<string, unknown>;
  largeFanoutThreshold: number;
  plan: CompiledWorkflowPlan;
}

export function toEstimate(value: Multiplicity): WorkflowEstimate {
  if (value.min === value.max) {
    return { kind: 'exact', value: value.min };
  }
  return { kind: 'range', min: value.min, max: value.max };
}

export function addMultiplicity(a: Multiplicity, b: Multiplicity): Multiplicity {
  return { min: a.min + b.min, max: a.max + b.max };
}

function multiplyMultiplicity(a: Multiplicity, b: Multiplicity): Multiplicity {
  return { min: a.min * b.min, max: a.max * b.max };
}

function foreachItemRange(
  node: Extract<WorkflowNode, { type: 'foreach' }>,
  state: EstimateState,
): { range: Multiplicity; dynamic: boolean; exceeded: boolean; count?: number } {
  const maxItems = Math.min(node.maxItems, state.limits.fanoutMaxItems);
  const literalLength = parseLiteralArrayLength(node.items);
  if (literalLength !== null) {
    return {
      range: { min: literalLength, max: literalLength },
      dynamic: false,
      exceeded: literalLength > maxItems,
      count: literalLength,
    };
  }
  const parsed = parseReferencePath(node.items);
  if (parsed.ok) {
    const context = createExpressionContext({ inputs: state.inputs });
    const value = resolveReferencePath(parsed.path, context);
    if (Array.isArray(value)) {
      const length = value.length;
      return {
        range: { min: length, max: length },
        dynamic: false,
        exceeded: length > maxItems,
        count: length,
      };
    }
  }
  return { range: { min: 0, max: maxItems }, dynamic: true, exceeded: false };
}

function loopIterationsRange(node: Extract<WorkflowNode, { type: 'loop' }>): Multiplicity {
  const min = node.while !== undefined ? 0 : 1;
  return { min, max: node.maxIterations };
}

function handleMultiplicity(node: WorkflowNode, handle: string, own: Multiplicity): Multiplicity {
  if (handle === 'error') {
    return { min: 0, max: 0 };
  }
  switch (node.type) {
    case 'branch':
    case 'foreach':
    case 'loop':
      return { min: 0, max: own.max };
    case 'parallel':
      return handle === 'done' ? own : { min: 0, max: own.max };
    default:
      return handle === 'out' ? own : { min: 0, max: own.max };
  }
}

function mergeInto(
  target: Map<string, Multiplicity>,
  nodeId: string,
  incoming: Multiplicity,
): void {
  const current = target.get(nodeId) ?? { min: 0, max: 0 };
  target.set(nodeId, {
    min: current.min + incoming.min,
    max: Math.max(current.max, incoming.max),
  });
}

export function estimateGraph(
  graph: CompiledWorkflowGraph,
  basePath: string,
  entry: Multiplicity,
  depth: number,
  state: EstimateState,
): void {
  const multiplicity = new Map<string, Multiplicity>();
  if (graph.startId.length > 0) {
    multiplicity.set(graph.startId, entry);
  }
  for (const nodeId of graph.order) {
    const compiled = graph.nodes[nodeId];
    if (compiled === undefined) {
      continue;
    }
    const own = multiplicity.get(nodeId) ?? { min: 0, max: 0 };
    const node = compiled.node;
    if (node.type !== 'start' && node.type !== 'end') {
      const pathTemplate = nodePathKey(basePath, node);
      state.drySteps.push({
        nodeId: node.id,
        nodeType: node.type,
        pathTemplate,
        depth,
        ...(node.phase !== undefined ? { phase: node.phase } : {}),
        executions: toEstimate(own),
      });
      state.steps = addMultiplicity(state.steps, own);
      if (node.type === 'agent') {
        state.agentCalls = addMultiplicity(state.agentCalls, own);
        const stat = state.agents.get(node.agentId) ?? {
          nodeIds: new Set<string>(),
          calls: { min: 0, max: 0 },
        };
        stat.nodeIds.add(node.id);
        stat.calls = addMultiplicity(stat.calls, own);
        state.agents.set(node.agentId, stat);
      }
      if (node.type === 'llm') {
        state.llmCalls = addMultiplicity(state.llmCalls, own);
        if (node.model === undefined) {
          state.warnings.push({
            code: WORKFLOW_PREFLIGHT_WARNING_CODES.llmModelDefault,
            severity: 'warning',
            nodeId: node.id,
            message: `llm "${node.id}" does not set model; the project default model will be used`,
          });
        }
      }
      if (node.type === 'decision') {
        state.decisionCalls = addMultiplicity(state.decisionCalls, own);
        if (node.model === undefined) {
          state.warnings.push({
            code: WORKFLOW_PREFLIGHT_WARNING_CODES.decisionModelDefault,
            severity: 'warning',
            nodeId: node.id,
            message: `decision "${node.id}" does not set model; the org default or first available decision model will be used`,
          });
        }
      }
      if (node.type === 'script') {
        const key = `${pathTemplate}:${node.id}`;
        if (!state.scripts.has(key)) {
          state.scripts.set(key, {
            nodeId: node.id,
            command: node.command,
            timeoutS: node.timeoutS,
          });
        }
      }
      if (node.type === 'foreach' && compiled.body !== undefined) {
        const items = foreachItemRange(node, state);
        if (items.dynamic) {
          state.warnings.push({
            code: WORKFLOW_PREFLIGHT_WARNING_CODES.dynamicFanout,
            severity: 'warning',
            nodeId: node.id,
            message: `foreach "${node.id}" items is dynamic; estimating 0..${items.range.max} items`,
          });
        }
        if (items.range.max > state.largeFanoutThreshold) {
          state.warnings.push({
            code: WORKFLOW_PREFLIGHT_WARNING_CODES.largeFanout,
            severity: 'warning',
            nodeId: node.id,
            message: `foreach "${node.id}" can fan out up to ${items.range.max} items`,
          });
        }
        if (items.exceeded) {
          const maxItems = Math.min(node.maxItems, state.limits.fanoutMaxItems);
          const message =
            items.count === undefined
              ? `foreach "${node.id}" items exceed maxItems ${maxItems}`
              : `foreach "${node.id}" has ${items.count} items, exceeding maxItems ${maxItems}`;
          state.warnings.push({
            code: WORKFLOW_PREFLIGHT_WARNING_CODES.foreachItemsExceedMax,
            severity: 'error',
            nodeId: node.id,
            message,
          });
        }
        estimateGraph(
          compiled.body,
          `${pathTemplate}[i]`,
          multiplyMultiplicity(own, items.range),
          depth + 1,
          state,
        );
      } else if (node.type === 'loop' && compiled.body !== undefined) {
        const iterations = loopIterationsRange(node);
        estimateGraph(
          compiled.body,
          `${pathTemplate}[i]`,
          multiplyMultiplicity(own, iterations),
          depth + 1,
          state,
        );
      } else if (node.type === 'parallel') {
        for (const branch of compiled.branches ?? []) {
          estimateGraph(
            branch.graph,
            parallelBranchPathKey(basePath, node, branch.id),
            own,
            depth + 1,
            state,
          );
        }
      }
    }
    for (const edge of graph.edges) {
      if (edge.from !== nodeId) {
        continue;
      }
      const next = handleMultiplicity(node, edge.fromHandle, own);
      mergeInto(multiplicity, edge.to, next);
    }
  }
}
