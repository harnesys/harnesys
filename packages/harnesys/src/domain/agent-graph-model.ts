import type { AgentGraph, AgentModelRef, Node } from './agent-definition.ts';

export const ORG_DECISION_MODEL_REF = 'org-decision';

type GraphNodes = Record<string, Node>;

type LlmNode = Extract<Node, { type: 'llm:generate' }>;
type RouteNode = Extract<Node, { type: 'control:route' }>;
export type ModelBearingNode = LlmNode | RouteNode;

export function isModelBearingNode(node: Node): node is ModelBearingNode {
  return node.type === 'llm:generate' || node.type === 'control:route';
}

export function modelRefOfNode(node: Node): AgentModelRef | undefined {
  if (!isModelBearingNode(node)) {
    return undefined;
  }
  const model = node.model;
  if (model === undefined || typeof model === 'string') {
    return undefined;
  }
  return model.provider && model.model ? model : undefined;
}

export function nodeNeedsModelSeed(node: Node): boolean {
  if (!isModelBearingNode(node)) {
    return false;
  }
  if (node.type === 'control:route' && node.model === ORG_DECISION_MODEL_REF) {
    return false;
  }
  return modelRefOfNode(node) === undefined;
}

export function modelRefsOfGraph(graph: AgentGraph): AgentModelRef[] {
  const refs: AgentModelRef[] = [];
  const seen = new Set<string>();
  for (const node of Object.values(graph.nodes)) {
    const ref = modelRefOfNode(node);
    if (ref === undefined) {
      continue;
    }
    const key = `${ref.provider}\u0000${ref.model}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    refs.push(ref);
  }
  return refs;
}

export function primaryModelRefOfGraph(graph: AgentGraph): AgentModelRef | undefined {
  const primary = graph.primary;
  if (primary === undefined) {
    return undefined;
  }
  const node = graph.nodes[primary];
  return node === undefined ? undefined : modelRefOfNode(node);
}

export function firstModelNodeId(graph: AgentGraph): string | undefined {
  const entries = Object.entries(graph.nodes);
  const llm = entries.find(([, node]) => node.type === 'llm:generate');
  if (llm !== undefined) {
    return llm[0];
  }
  return entries.find(([, node]) => isModelBearingNode(node))?.[0];
}

export function seedGraphModelRefs<T extends AgentGraph>(graph: T, ref: AgentModelRef): T {
  const nodes: GraphNodes = { ...graph.nodes };
  let changed = false;
  for (const [id, node] of Object.entries(nodes)) {
    if (!isModelBearingNode(node) || !nodeNeedsModelSeed(node)) {
      continue;
    }
    nodes[id] = { ...node, model: ref };
    changed = true;
  }
  let primary = graph.primary;
  const primaryNode = primary === undefined ? undefined : nodes[primary];
  if (primaryNode === undefined || !isModelBearingNode(primaryNode)) {
    primary = firstModelNodeId({ ...graph, nodes });
    if (primary !== graph.primary) {
      changed = true;
    }
  }
  if (!changed) {
    return graph;
  }
  return {
    ...graph,
    nodes,
    ...(primary === undefined ? {} : { primary }),
  };
}
