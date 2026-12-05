import type { Node } from 'harnesys';
import type { AgentGraphFlowEdge, AgentGraphFlowNode } from './agent-graph-document';
import type { SuggestionContext } from './agent-graph-help';

function typeOfNode(nodes: AgentGraphFlowNode[], id: string): string | undefined {
  return nodes.find((node) => node.id === id)?.data.spec.type;
}
function mapBodyOf(node: Node): string[] {
  if (node.type !== 'control:map' || !Array.isArray(node.body)) {
    return [];
  }
  return node.body;
}
export function edgeSelectionAt(
  edges: AgentGraphFlowEdge[],
  nodes: AgentGraphFlowNode[],
  index: number,
):
  | {
      index: number;
      sourceType: string | undefined;
      edge: { from: string; to: string; when?: string };
    }
  | undefined {
  const edge = edges[index];
  if (!edge) {
    return undefined;
  }
  return {
    index,
    sourceType: typeOfNode(nodes, edge.source),
    edge: {
      from: edge.source,
      to: edge.target,
      ...(edge.data?.when !== undefined ? { when: edge.data.when } : {}),
    },
  };
}
export function issueSeverityByNode(
  issues: { nodeId?: string; severity: 'error' | 'warning' }[],
): Map<string, 'error' | 'warning'> {
  const map = new Map<string, 'error' | 'warning'>();
  for (const issue of issues) {
    if (issue.nodeId === undefined) {
      continue;
    }
    if (map.get(issue.nodeId) !== 'error') {
      map.set(issue.nodeId, issue.severity);
    }
  }
  return map;
}
export function withoutIssueMarks(nodes: AgentGraphFlowNode[]): AgentGraphFlowNode[] {
  return nodes.map((node) => {
    if (node.data.issue === undefined) {
      return node;
    }
    const { issue: _issue, ...data } = node.data;
    return { ...node, data };
  });
}
export function issueTitle(issue: 'error' | 'warning' | undefined): string | undefined {
  if (issue === 'error') {
    return 'This node has errors. Select it to see them.';
  }
  if (issue === 'warning') {
    return 'This node has warnings. Select it to see them.';
  }
  return undefined;
}
export function suggestionContextFor(
  nodes: AgentGraphFlowNode[],
  edges: AgentGraphFlowEdge[],
  nodeId: string | undefined,
): SuggestionContext {
  const typesBefore =
    nodeId === undefined
      ? []
      : edges
          .filter((edge) => edge.target === nodeId)
          .map((edge) => typeOfNode(nodes, edge.source))
          .filter((type): type is string => type !== undefined);
  return {
    typesBefore,
    typesInGraph: nodes.map((node) => node.data.spec.type),
    inMapBody:
      nodeId !== undefined && nodes.some((node) => mapBodyOf(node.data.spec).includes(nodeId)),
  };
}
