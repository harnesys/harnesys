import {
  AgentConfigSchema,
  type AgentEngineRef,
  AgentEngineSchema,
  type EvalJsonValue,
  EvalJsonValueSchema,
  type EvalVariantSnapshot,
} from '@harnesys/contracts';
import {
  type AgentBudget,
  type AgentDefinition,
  type AgentGraph,
  type AgentModelRef,
  type Diagnostic,
  firstModelNodeId,
  isModelBearingNode,
  primaryModelRefOfGraph,
  validateStructural,
} from 'harnesys';
import { EvalLabValidation } from './eval-lab.error.ts';

export function variantGraphOfConfig(config: Record<string, EvalJsonValue>): AgentGraph {
  const raw = config.graphJson;
  if (raw === null || raw === undefined || typeof raw !== 'object' || Array.isArray(raw)) {
    return { nodes: {}, edges: [] };
  }
  const nodes = raw.nodes;
  if (nodes === null || nodes === undefined || typeof nodes !== 'object' || Array.isArray(nodes)) {
    return { nodes: {}, edges: [] };
  }
  const graph = JSON.parse(JSON.stringify(raw)) as AgentGraph;
  if (!Array.isArray(graph.edges)) {
    graph.edges = [];
  }
  return graph;
}

export function harnessEngineOfConfig(
  config: Record<string, unknown>,
): Extract<AgentEngineRef, { kind: 'harness' }> | null {
  const raw = config.engineJson ?? config.engine;
  const parsed = AgentEngineSchema.safeParse(raw);
  return parsed.success && parsed.data.kind === 'harness' ? parsed.data : null;
}

export function applyPrimaryModelToConfig(
  config: Record<string, EvalJsonValue>,
  ref: AgentModelRef,
): Record<string, EvalJsonValue> {
  const harness = harnessEngineOfConfig(config);
  if (harness !== null) {
    const model = `${ref.provider}/${ref.model}`;
    const next: Record<string, unknown> = { ...harness, model };
    if (ref.effort === undefined) {
      delete next.effort;
    } else {
      next.effort = ref.effort;
    }
    const cloned: unknown = JSON.parse(JSON.stringify(next));
    const parsed = EvalJsonValueSchema.safeParse(cloned);
    if (!parsed.success) {
      throw new EvalLabValidation('variant_config_invalid', { issues: parsed.error.issues });
    }
    return { ...config, engineJson: parsed.data };
  }
  const graph = variantGraphOfConfig(config);
  const primaryNode = graph.primary === undefined ? undefined : graph.nodes[graph.primary];
  const primary =
    primaryNode !== undefined && isModelBearingNode(primaryNode)
      ? graph.primary
      : firstModelNodeId(graph);
  const node = primary === undefined ? undefined : graph.nodes[primary];
  if (primary === undefined || node === undefined || !isModelBearingNode(node)) {
    throw new EvalLabValidation('variant_graph_invalid', {
      reason: 'model_node_missing',
      message: 'agent graph has no model-bearing node to patch',
    });
  }
  const nextGraph = {
    ...graph,
    primary,
    nodes: { ...graph.nodes, [primary]: { ...node, model: ref } },
  };
  const cloned: unknown = JSON.parse(JSON.stringify(nextGraph));
  const parsed = EvalJsonValueSchema.safeParse(cloned);
  if (!parsed.success) {
    throw new EvalLabValidation('variant_config_invalid', { issues: parsed.error.issues });
  }
  return { ...config, graphJson: parsed.data };
}

function budgetOfConfig(config: Record<string, EvalJsonValue>): AgentBudget {
  const raw = config.budgetJson;
  if (raw === null || raw === undefined || typeof raw !== 'object' || Array.isArray(raw)) {
    return { maxSteps: 50, policy: 'ask' };
  }
  return structuredClone(raw) as AgentBudget;
}

export function assertSnapshotConfigValid(snapshot: EvalVariantSnapshot): void {
  const config = AgentConfigSchema.safeParse(snapshot.config);
  if (!config.success) {
    throw new EvalLabValidation('variant_config_invalid', { issues: config.error.issues });
  }
  if (harnessEngineOfConfig(snapshot.config) !== null || snapshot.config.graphJson === undefined) {
    return;
  }
  const graph = variantGraphOfConfig(snapshot.config);
  const definition: AgentDefinition = {
    id: 'eval-variant',
    prompts: { main: { instructions: snapshot.instructions } },
    graph,
    budget: budgetOfConfig(snapshot.config),
  };
  let diagnostics: Diagnostic[];
  try {
    diagnostics = validateStructural(definition);
  } catch (error) {
    throw new EvalLabValidation('variant_graph_invalid', {
      reason: 'malformed_graph',
      message: error instanceof Error ? error.message : String(error),
    });
  }
  const errors = diagnostics.filter((item) => item.severity === 'error');
  if (errors.length > 0) {
    throw new EvalLabValidation('variant_graph_invalid', { issues: errors });
  }
}

export function assertSnapshotRunnable(snapshot: EvalVariantSnapshot): void {
  assertSnapshotConfigValid(snapshot);
  if (harnessEngineOfConfig(snapshot.config) !== null) {
    return;
  }
  let primary: AgentModelRef | undefined;
  try {
    primary = primaryModelRefOfGraph(variantGraphOfConfig(snapshot.config));
  } catch (error) {
    throw new EvalLabValidation('variant_graph_invalid', {
      reason: 'malformed_graph',
      message: error instanceof Error ? error.message : String(error),
    });
  }
  if (primary === undefined) {
    throw new EvalLabValidation('variant_not_runnable', { reason: 'graph_model_missing' });
  }
}
