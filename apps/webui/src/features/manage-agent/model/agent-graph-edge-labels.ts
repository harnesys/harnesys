import type {
  AgentGraphFlowEdge,
  AgentGraphFlowEdgeData,
  AgentGraphFlowNode,
  EdgeRoute,
  GraphRankdir,
} from './agent-graph-document';
import {
  backEdgePoints,
  EDGE_GAP,
  type Point,
  parallelPoints,
  pointAlong,
  straightPoints,
  viaPoints,
} from './agent-graph-edge-path';
import { GRAPH_NODE_HEIGHT, GRAPH_NODE_WIDTH, LANE_CLEARANCE } from './agent-graph-layout';

export const LABEL_SIZE = { width: 196, height: 24 };
const SEARCH_FRACTIONS = Array.from({ length: 21 }, (_, i) =>
  i % 2 === 0 ? 0.5 - (i / 2) * 0.04 : 0.5 + Math.ceil(i / 2) * 0.04,
);
interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
function nodeRects(nodes: AgentGraphFlowNode[]): Rect[] {
  return nodes.map((node) => ({
    left: node.position.x - 4,
    top: node.position.y - 4,
    right: node.position.x + (node.measured?.width ?? GRAPH_NODE_WIDTH) + 4,
    bottom: node.position.y + (node.measured?.height ?? GRAPH_NODE_HEIGHT) + 4,
  }));
}
function sizeOf(node: AgentGraphFlowNode): { width: number; height: number } {
  return {
    width: node.measured?.width ?? GRAPH_NODE_WIDTH,
    height: node.measured?.height ?? GRAPH_NODE_HEIGHT,
  };
}
function handlesOf(edge: AgentGraphFlowEdge, nodes: AgentGraphFlowNode[], vertical: boolean) {
  const source = nodes.find((node) => node.id === edge.source);
  const target = nodes.find((node) => node.id === edge.target);
  if (!source || !target) {
    return undefined;
  }
  const from = sizeOf(source);
  const to = sizeOf(target);
  if (vertical) {
    return {
      source: { x: source.position.x + from.width / 2, y: source.position.y + from.height },
      target: { x: target.position.x + to.width / 2, y: target.position.y },
    };
  }
  return {
    source: { x: source.position.x + from.width, y: source.position.y + from.height / 2 },
    target: { x: target.position.x, y: target.position.y + to.height / 2 },
  };
}
function routePoints(
  source: Point,
  target: Point,
  route: EdgeRoute | undefined,
  vertical: boolean,
): Point[] {
  const options = { gap: EDGE_GAP, vertical };
  if (route?.kind === 'back') {
    const lane = (vertical ? GRAPH_NODE_WIDTH : GRAPH_NODE_HEIGHT) / 2 + LANE_CLEARANCE;
    return backEdgePoints(source, target, { ...options, side: route.side, lane });
  }
  if (route?.kind === 'parallel') {
    return parallelPoints(source, target, { ...options, ...route });
  }
  return straightPoints(source, target, vertical);
}
export function edgePolyline(
  edge: AgentGraphFlowEdge,
  nodes: AgentGraphFlowNode[],
  rankdir: GraphRankdir,
): Point[] {
  const vertical = rankdir === 'TB';
  const handles = handlesOf(edge, nodes, vertical);
  if (!handles) {
    return [];
  }
  if (edge.data.label !== undefined) {
    return viaPoints(handles.source, handles.target, edge.data.label, vertical);
  }
  return routePoints(handles.source, handles.target, edge.data.route, vertical);
}
/** Stable label key for the n-th edge between the same two nodes (`from>to#n`). */
export function edgeLabelKeys(pairs: [string, string][]): string[] {
  const seen = new Map<string, number>();
  return pairs.map(([from, to]) => {
    const pair = `${from}>${to}`;
    const occurrence = seen.get(pair) ?? 0;
    seen.set(pair, occurrence + 1);
    return `${pair}#${occurrence}`;
  });
}
function labelRect(point: Point): Rect {
  return {
    left: point.x - LABEL_SIZE.width / 2,
    top: point.y - LABEL_SIZE.height / 2,
    right: point.x + LABEL_SIZE.width / 2,
    bottom: point.y + LABEL_SIZE.height / 2,
  };
}
function overlapArea(a: Rect, b: Rect): number {
  const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return width > 0 && height > 0 ? width * height : 0;
}
function overlapOf(point: Point, rects: Rect[]): number {
  const rect = labelRect(point);
  return rects.reduce((sum, other) => sum + overlapArea(rect, other), 0);
}
function freeFraction(points: Point[], rects: Rect[]): number {
  return SEARCH_FRACTIONS.reduce((best, fraction) =>
    overlapOf(pointAlong(points, fraction), rects) < overlapOf(pointAlong(points, best), rects)
      ? fraction
      : best,
  );
}
function withLabelData(
  edge: AgentGraphFlowEdge,
  data: Pick<AgentGraphFlowEdgeData, 'labelKey' | 'labelAt' | 'label'>,
): AgentGraphFlowEdge {
  return { ...edge, data: { ...edge.data, ...data } };
}
export function withEdgeLabels(
  edges: AgentGraphFlowEdge[],
  nodes: AgentGraphFlowNode[],
  rankdir: GraphRankdir,
): AgentGraphFlowEdge[] {
  const keys = edgeLabelKeys(edges.map((edge) => [edge.source, edge.target]));
  const obstacles = nodeRects(nodes);
  const placed: Rect[] = [];
  return edges.map((edge, index) => {
    const key = keys[index];
    const when = edge.data.when;
    if (key === undefined || when === undefined || when === '') {
      return edge;
    }
    const points = edgePolyline(edge, nodes, rankdir);
    if (points.length < 2) {
      return edge;
    }
    if (edge.data.label !== undefined) {
      placed.push(labelRect(edge.data.label));
      return withLabelData(edge, { labelKey: key, labelAt: undefined, label: edge.data.label });
    }
    const labelAt = freeFraction(points, [...obstacles, ...placed]);
    placed.push(labelRect(pointAlong(points, labelAt)));
    return withLabelData(edge, { labelKey: key, labelAt, label: undefined });
  });
}
export function withEdgeLabel(
  edges: AgentGraphFlowEdge[],
  key: string,
  position: Point,
): AgentGraphFlowEdge[] {
  return edges.map((edge) =>
    edge.data.labelKey === key
      ? withLabelData(edge, { labelKey: key, labelAt: undefined, label: position })
      : edge,
  );
}
export function withoutEdgeLabels(edges: AgentGraphFlowEdge[]): AgentGraphFlowEdge[] {
  return edges.map((edge) =>
    withLabelData(edge, { labelKey: undefined, labelAt: undefined, label: undefined }),
  );
}
