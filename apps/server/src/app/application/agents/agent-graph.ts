import type { AgentPrimaryModel } from '@harnesys/contracts';
import {
  type AgentGraph,
  type AgentModelRef,
  type Diagnostic,
  firstModelNodeId,
  isModelBearingNode,
  nodeNeedsModelSeed,
  primaryModelRefOfGraph,
  seedGraphModelRefs,
  validateStructural,
} from 'harnesys';
import { AgentValidationException } from '../../domain/agent/agent.error.ts';

export function agentGraphOfConfig(config: Record<string, unknown> | undefined): AgentGraph {
  const raw = config?.graphJson;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { nodes: {}, edges: [] };
  }
  const graph = raw as AgentGraph;
  return {
    nodes: graph.nodes ?? {},
    edges: graph.edges ?? [],
    ...(typeof graph.primary === 'string' ? { primary: graph.primary } : {}),
  };
}

export function primaryModelOfConfig(
  config: Record<string, unknown> | undefined,
): AgentPrimaryModel | null {
  const ref = primaryModelRefOfGraph(agentGraphOfConfig(config));
  return ref === undefined ? null : toPrimaryModel(ref);
}

export function toPrimaryModel(ref: AgentModelRef): AgentPrimaryModel {
  return {
    provider: ref.provider,
    model: ref.model,
    ...(ref.effort === undefined ? {} : { effort: ref.effort }),
  };
}

export function graphNeedsModelSeed(config: Record<string, unknown>): boolean {
  const graph = agentGraphOfConfig(config);
  return Object.values(graph.nodes).some((node) => nodeNeedsModelSeed(node));
}

const GRAPH_PATH_PREFIX = 'graph.';

export function graphConfigErrors(config: Record<string, unknown>): Diagnostic[] {
  const raw = config.graphJson;
  if (raw === undefined) {
    return [];
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return [
      {
        code: 'graph_invalid',
        severity: 'error',
        message: 'graphJson must be an object with nodes and edges',
        path: 'graph',
      },
    ];
  }
  const graph = agentGraphOfConfig(config);
  try {
    return validateStructural({
      id: 'agent',
      prompts: { main: { instructions: '' } },
      graph,
    }).filter(
      (diagnostic) =>
        diagnostic.severity === 'error' &&
        (diagnostic.path?.startsWith(GRAPH_PATH_PREFIX) ?? false),
    );
  } catch (error) {
    return [
      {
        code: 'graph_invalid',
        severity: 'error',
        message: error instanceof Error ? error.message : 'graph could not be validated',
        path: 'graph',
      },
    ];
  }
}

export function assertValidGraphConfig(config: Record<string, unknown>): void {
  const errors = graphConfigErrors(config);
  if (errors.length === 0) {
    return;
  }
  throw new AgentValidationException(
    `invalid agent graph: ${errors.map((error) => `${error.code}: ${error.message}`).join('; ')}`,
    {
      issues: errors.map((error) => ({
        path: error.path?.split('.') ?? [],
        message: `${error.code}: ${error.message}`,
      })),
    },
  );
}

export function withPrimaryGraphModel(
  config: Record<string, unknown>,
  ref: AgentModelRef,
): Record<string, unknown> {
  const raw = config.graphJson;
  const graph =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as AgentGraph)
      : { nodes: {}, edges: [] };
  const primaryNode = graph.primary === undefined ? undefined : graph.nodes[graph.primary];
  const primary =
    primaryNode !== undefined && isModelBearingNode(primaryNode)
      ? graph.primary
      : firstModelNodeId(graph);
  const node = primary === undefined ? undefined : graph.nodes[primary];
  if (primary === undefined || node === undefined || !isModelBearingNode(node)) {
    throw new Error('agent graph has no model-bearing node to patch');
  }
  return {
    ...config,
    graphJson: {
      ...graph,
      primary,
      nodes: { ...graph.nodes, [primary]: { ...node, model: ref } },
    },
  };
}

export function withSeededGraphModels(
  config: Record<string, unknown>,
  ref: AgentModelRef,
): Record<string, unknown> {
  const raw = config.graphJson;
  const graph =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as AgentGraph)
      : { nodes: {}, edges: [] };
  return { ...config, graphJson: seedGraphModelRefs(graph, ref) };
}
