import type { AgentPrimaryModel } from '@harnesys/contracts';
import {
  type AgentGraph,
  type AgentModelRef,
  firstModelNodeId,
  isModelBearingNode,
  modelRefOfNode,
  primaryModelRefOfGraph,
  seedGraphModelRefs,
} from 'harnesys';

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
  return Object.values(graph.nodes).some(
    (node) => isModelBearingNode(node) && modelRefOfNode(node) === undefined,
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
