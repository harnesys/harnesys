import {
  backEdgePoints,
  EDGE_GAP,
  type Point,
  parallelPoints,
  pointAlong,
  straightPoints,
} from '@/features/manage-agent/model/agent-graph-edge-path';
import { LANE_CLEARANCE } from '@/features/manage-agent/model/agent-graph-layout';

export const BOARD_NODE_WIDTH = 256;
export const BOARD_NODE_HEIGHT = 132;
const BACK_LANE_STEP = 30;
const LABEL_MAX_WIDTH = 208;
const LABEL_HEIGHT = 20;
const LABEL_CHAR_WIDTH = 5.6;
const LABEL_PADDING = 16;

export type BoardFlowRoute =
  | { kind: 'straight' }
  | { kind: 'parallel'; index: number; count: number }
  | { kind: 'back'; side: -1 | 1; laneOffset: number };

export interface BoardFlowEdgePlacement {
  route: BoardFlowRoute;
  labelAt: number;
}

export interface BoardFlowRouteNode {
  id: string;
  position: Point;
}

interface FlowRouteEdge {
  id: string;
  source: string;
  target: string;
  sourceTop: number;
  targetTop: number;
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const SEARCH_FRACTIONS = Array.from({ length: 21 }, (_, index) =>
  index % 2 === 0 ? 0.5 - (index / 2) * 0.04 : 0.5 + Math.ceil(index / 2) * 0.04,
);

export function boardRoutePoints(
  source: Point,
  target: Point,
  route: BoardFlowRoute,
  vertical = false,
): Point[] {
  const options = { gap: EDGE_GAP, vertical };
  if (route.kind === 'back') {
    const baseLane = (vertical ? BOARD_NODE_WIDTH : BOARD_NODE_HEIGHT) / 2 + LANE_CLEARANCE;
    return backEdgePoints(source, target, {
      ...options,
      side: route.side,
      lane: baseLane + route.laneOffset * BACK_LANE_STEP,
    });
  }
  if (route.kind === 'parallel') {
    return parallelPoints(source, target, { ...options, ...route });
  }
  return straightPoints(source, target, vertical);
}

function centerOf(node: BoardFlowRouteNode): Point {
  return {
    x: node.position.x + BOARD_NODE_WIDTH / 2,
    y: node.position.y + BOARD_NODE_HEIGHT / 2,
  };
}

function freerSide(nodes: BoardFlowRouteNode[], from: Point): -1 | 1 {
  const crossed = (side: -1 | 1) => {
    const laneY = from.y + side * (BOARD_NODE_HEIGHT / 2 + LANE_CLEARANCE);
    return nodes.filter((node) => {
      const center = centerOf(node);
      return Math.abs(center.y - laneY) < BOARD_NODE_HEIGHT / 2;
    }).length;
  };
  return crossed(1) < crossed(-1) ? 1 : -1;
}

function handlePoints(
  source: BoardFlowRouteNode,
  target: BoardFlowRouteNode,
  sourceTop: number,
  targetTop: number,
) {
  const from = centerOf(source);
  const to = centerOf(target);
  return {
    source: {
      x: from.x + BOARD_NODE_WIDTH / 2,
      y: source.position.y + (BOARD_NODE_HEIGHT * sourceTop) / 100,
    },
    target: {
      x: to.x - BOARD_NODE_WIDTH / 2,
      y: target.position.y + (BOARD_NODE_HEIGHT * targetTop) / 100,
    },
  };
}

function labelSize(label: string): { width: number; height: number } {
  return {
    width: Math.min(LABEL_MAX_WIDTH, label.length * LABEL_CHAR_WIDTH + LABEL_PADDING),
    height: LABEL_HEIGHT,
  };
}

function labelRect(point: Point, label: string): Box {
  const size = labelSize(label);
  return {
    left: point.x - size.width / 2,
    top: point.y - size.height / 2,
    right: point.x + size.width / 2,
    bottom: point.y + size.height / 2,
  };
}

function overlapArea(left: Box, right: Box): number {
  const width = Math.min(left.right, right.right) - Math.max(left.left, right.left);
  const height = Math.min(left.bottom, right.bottom) - Math.max(left.top, right.top);
  return width > 0 && height > 0 ? width * height : 0;
}

function overlapOf(point: Point, label: string, boxes: Box[]): number {
  const rect = labelRect(point, label);
  return boxes.reduce((sum, box) => sum + overlapArea(rect, box), 0);
}

function freeFraction(points: Point[], label: string, boxes: Box[]): number {
  let best = SEARCH_FRACTIONS[0] ?? 0.5;
  let bestOverlap = overlapOf(pointAlong(points, best), label, boxes);
  for (const fraction of SEARCH_FRACTIONS.slice(1)) {
    const overlap = overlapOf(pointAlong(points, fraction), label, boxes);
    if (overlap < bestOverlap) {
      best = fraction;
      bestOverlap = overlap;
    }
  }
  return best;
}

export function placeBoardFlowEdges(input: {
  edges: FlowRouteEdge[];
  labels: ReadonlyMap<string, string>;
  nodes: BoardFlowRouteNode[];
}): Map<string, BoardFlowEdgePlacement> {
  const nodeById = new Map(input.nodes.map((node) => [node.id, node]));
  const pairCounts = new Map<string, number>();
  for (const edge of input.edges) {
    const key = `${edge.source}>${edge.target}`;
    pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
  }
  const pairSeen = new Map<string, number>();
  const backCounts = new Map<string, number>();
  const obstacles: Box[] = input.nodes.map((node) => ({
    left: node.position.x - 4,
    top: node.position.y - 4,
    right: node.position.x + BOARD_NODE_WIDTH + 4,
    bottom: node.position.y + BOARD_NODE_HEIGHT + 4,
  }));
  const placedLabels: Box[] = [];
  const placements = new Map<string, BoardFlowEdgePlacement>();
  for (const edge of input.edges) {
    const source = nodeById.get(edge.source);
    const target = nodeById.get(edge.target);
    if (source === undefined || target === undefined) {
      placements.set(edge.id, { route: { kind: 'straight' }, labelAt: 0.5 });
      continue;
    }
    const key = `${edge.source}>${edge.target}`;
    const count = pairCounts.get(key) ?? 1;
    const index = pairSeen.get(key) ?? 0;
    pairSeen.set(key, index + 1);
    const from = centerOf(source);
    const to = centerOf(target);
    const backward = to.x < from.x || edge.source === edge.target;
    let route: BoardFlowRoute;
    if (backward) {
      const backKey = `${edge.source}>${edge.target}`;
      const laneOffset = backCounts.get(backKey) ?? 0;
      backCounts.set(backKey, laneOffset + 1);
      route = { kind: 'back', side: freerSide(input.nodes, from), laneOffset };
    } else if (count > 1) {
      route = { kind: 'parallel', index, count };
    } else {
      route = { kind: 'straight' };
    }
    const handles = handlePoints(source, target, edge.sourceTop, edge.targetTop);
    const points = boardRoutePoints(handles.source, handles.target, route);
    const label = input.labels.get(edge.id) ?? '';
    const labelAt = freeFraction(points, label, [...obstacles, ...placedLabels]);
    placedLabels.push(labelRect(pointAlong(points, labelAt), label));
    placements.set(edge.id, { route, labelAt });
  }
  return placements;
}
