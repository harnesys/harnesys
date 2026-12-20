import type { WorkflowGraph, WorkflowNode, WorkflowSpec } from '@harnesys/contracts';

export interface WorkflowSubflowRef {
  nodeId: string;
  workflowId: string;
  versionId?: string;
}

function collectSubflowsFromGraph(graph: WorkflowGraph, into: WorkflowSubflowRef[]): void {
  for (const node of graph.nodes) {
    collectSubflowsFromNode(node, into);
  }
}

function collectSubflowsFromNode(node: WorkflowNode, into: WorkflowSubflowRef[]): void {
  if (node.type === 'subflow') {
    into.push({
      nodeId: node.id,
      workflowId: node.workflowId,
      ...(node.versionId === undefined ? {} : { versionId: node.versionId }),
    });
    return;
  }
  if (node.type === 'parallel') {
    for (const branch of node.branches) {
      collectSubflowsFromGraph(branch.graph, into);
    }
    return;
  }
  if (node.type === 'foreach' || node.type === 'loop') {
    collectSubflowsFromGraph(node.body, into);
  }
}

export function collectWorkflowSubflowRefs(spec: WorkflowSpec): WorkflowSubflowRef[] {
  const refs: WorkflowSubflowRef[] = [];
  collectSubflowsFromGraph(spec.graph, refs);
  return refs;
}

function mapGraphAgentIds(graph: WorkflowGraph, mapping: Record<string, string>): WorkflowGraph {
  return {
    nodes: graph.nodes.map((node) => mapNodeAgentIds(node, mapping)),
    edges: graph.edges,
    ...(graph.layout === undefined ? {} : { layout: graph.layout }),
  };
}

function mapNodeAgentIds(node: WorkflowNode, mapping: Record<string, string>): WorkflowNode {
  if (node.type === 'agent') {
    const mapped = mapping[node.agentId];
    return mapped === undefined || mapped === node.agentId ? node : { ...node, agentId: mapped };
  }
  if (node.type === 'parallel') {
    return {
      ...node,
      branches: node.branches.map((branch) => ({
        ...branch,
        graph: mapGraphAgentIds(branch.graph, mapping),
      })),
    };
  }
  if (node.type === 'foreach' || node.type === 'loop') {
    return { ...node, body: mapGraphAgentIds(node.body, mapping) };
  }
  return node;
}

export function mapWorkflowSpecAgentIds(
  spec: WorkflowSpec,
  mapping: Record<string, string>,
): WorkflowSpec {
  if (Object.keys(mapping).length === 0) {
    return spec;
  }
  return { ...spec, graph: mapGraphAgentIds(spec.graph, mapping) };
}
