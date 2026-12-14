import dagre from 'dagre';
import type {
  AgentGraphFlowEdge,
  AgentGraphFlowNode,
  EdgeRoute,
  GraphNodePosition,
  GraphRankdir,
} from './agent-graph-document';
export const GRAPH_NODE_WIDTH = 168;
export const GRAPH_NODE_HEIGHT = 48;
export interface LayoutGraphNode {
  id: string;
}
export interface LayoutGraphEdge {
  source: string;
  target: string;
}
export interface LayoutNodeSize {
  width: number;
  height: number;
}
export interface LayoutGraphSpacing {
  nodesep?: number;
  ranksep?: number;
  marginx?: number;
  marginy?: number;
}
const DEFAULT_NODE_SIZE: LayoutNodeSize = {
  width: GRAPH_NODE_WIDTH,
  height: GRAPH_NODE_HEIGHT,
};
export function layoutGraph(
  nodes: LayoutGraphNode[],
  edges: LayoutGraphEdge[],
  rankdir: GraphRankdir,
  size: LayoutNodeSize = DEFAULT_NODE_SIZE,
  spacing: LayoutGraphSpacing = {},
): Record<string, GraphNodePosition> {
  const graph = new dagre.graphlib.Graph();
  graph.setDefaultEdgeLabel(() => ({}));
  graph.setGraph({
    rankdir,
    nodesep: spacing.nodesep ?? 72,
    ranksep: spacing.ranksep ?? 120,
    marginx: spacing.marginx ?? 40,
    marginy: spacing.marginy ?? 40,
  });
  for (const node of nodes) {
    graph.setNode(node.id, { width: size.width, height: size.height });
  }
  for (const edge of edges) {
    graph.setEdge(edge.source, edge.target);
  }
  dagre.layout(graph);
  const positions: Record<string, GraphNodePosition> = {};
  for (const node of nodes) {
    const placed = graph.node(node.id);
    positions[node.id] = {
      x: placed.x - size.width / 2,
      y: placed.y - size.height / 2,
    };
  }
  return positions;
}

export function withAutoLayout(
  nodes: AgentGraphFlowNode[],
  edges: AgentGraphFlowEdge[],
  rankdir: GraphRankdir,
): AgentGraphFlowNode[] {
  const positions = layoutGraph(
    nodes.map((node) => ({ id: node.id })),
    edges.map((edge) => ({ source: edge.source, target: edge.target })),
    rankdir,
  );
  return nodes.map((node) => ({ ...node, position: positions[node.id] ?? node.position }));
}
export const LANE_CLEARANCE = 24;
interface Center {
  x: number;
  y: number;
}
function centerOf(node: AgentGraphFlowNode): Center {
  return {
    x: node.position.x + GRAPH_NODE_WIDTH / 2,
    y: node.position.y + GRAPH_NODE_HEIGHT / 2,
  };
}
function freerSide(
  nodes: AgentGraphFlowNode[],
  laneAt: { x: number; y: number },
  vertical: boolean,
) {
  const crossed = (side: -1 | 1) => {
    const lane = vertical
      ? laneAt.x + side * (GRAPH_NODE_WIDTH / 2 + LANE_CLEARANCE)
      : laneAt.y + side * (GRAPH_NODE_HEIGHT / 2 + LANE_CLEARANCE);
    const half = vertical ? GRAPH_NODE_WIDTH / 2 : GRAPH_NODE_HEIGHT / 2;
    return nodes.filter((node) => {
      const center = centerOf(node);
      return Math.abs((vertical ? center.x : center.y) - lane) < half;
    }).length;
  };
  return crossed(1) < crossed(-1) ? 1 : -1;
}
export function routeEdges(
  edges: AgentGraphFlowEdge[],
  nodes: AgentGraphFlowNode[],
  rankdir: GraphRankdir,
): AgentGraphFlowEdge[] {
  const counts = new Map<string, number>();
  for (const edge of edges) {
    const key = `${edge.source}>${edge.target}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  return edges.map((edge) => {
    const source = nodes.find((node) => node.id === edge.source);
    const target = nodes.find((node) => node.id === edge.target);
    if (!source || !target) {
      return edge;
    }
    const key = `${edge.source}>${edge.target}`;
    const count = counts.get(key) ?? 1;
    const index = seen.get(key) ?? 0;
    seen.set(key, index + 1);
    const from = centerOf(source);
    const to = centerOf(target);
    const vertical = rankdir === 'TB';
    const backward = vertical ? to.y < from.y : to.x < from.x;
    let route: EdgeRoute | undefined;
    if (backward) {
      route = { kind: 'back', side: freerSide(nodes, from, vertical) };
    } else if (count > 1) {
      route = { kind: 'parallel', index, count };
    }
    const { route: _previous, ...data } = edge.data;
    return route === undefined ? { ...edge, data } : { ...edge, data: { ...data, route } };
  });
}
