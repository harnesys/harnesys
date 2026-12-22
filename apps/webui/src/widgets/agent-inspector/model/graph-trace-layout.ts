import type { AgentGraph } from '@harnesys/studio-shared';
import type { Edge } from 'harnesys';
import { layoutGraph } from '@/features/manage-agent';

export const TRACE_NODE_WIDTH = 156;
export const TRACE_NODE_HEIGHT = 40;
const HORIZONTAL_PADDING = 22;
const VERTICAL_PADDING = 18;

export interface TraceNodePosition {
  x: number;
  y: number;
}

export interface TraceGraphBounds {
  positions: Record<string, TraceNodePosition>;
  minX: number;
  minY: number;
  width: number;
  height: number;
}

export function traceGraphBounds(graph: AgentGraph): TraceGraphBounds {
  const ids = Object.keys(graph.nodes);
  if (ids.length === 0) {
    return { positions: {}, minX: 0, minY: 0, width: 0, height: 0 };
  }
  const raw = layoutGraph(
    ids.map((id) => ({ id })),
    graph.edges.map((edge) => ({ source: edge.from, target: edge.to })),
    'TB',
    { width: TRACE_NODE_WIDTH, height: TRACE_NODE_HEIGHT },
    { nodesep: 14, ranksep: 26, marginx: 0, marginy: 0 },
  );
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const id of ids) {
    const pos = raw[id] ?? { x: 0, y: 0 };
    minX = Math.min(minX, pos.x);
    minY = Math.min(minY, pos.y);
    maxX = Math.max(maxX, pos.x + TRACE_NODE_WIDTH);
    maxY = Math.max(maxY, pos.y + TRACE_NODE_HEIGHT);
  }
  minX -= HORIZONTAL_PADDING;
  minY -= VERTICAL_PADDING;
  maxX += HORIZONTAL_PADDING;
  maxY += VERTICAL_PADDING;
  const positions: Record<string, TraceNodePosition> = {};
  for (const id of ids) {
    const pos = raw[id] ?? { x: 0, y: 0 };
    positions[id] = { x: pos.x - minX, y: pos.y - minY };
  }
  return {
    positions,
    minX: 0,
    minY: 0,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

export interface TraceEdgeGeometry {
  d: string;
  labelX: number;
  labelY: number;
  dashed: boolean;
}

export function traceEdgeGeometry(
  edge: Edge,
  positions: Record<string, TraceNodePosition>,
  bounds: TraceGraphBounds,
): TraceEdgeGeometry | null {
  const from = positions[edge.from];
  const to = positions[edge.to];
  if (!from || !to) {
    return null;
  }
  const fromCx = from.x + TRACE_NODE_WIDTH / 2;
  const toCx = to.x + TRACE_NODE_WIDTH / 2;
  const fromCy = from.y + TRACE_NODE_HEIGHT / 2;
  const toCy = to.y + TRACE_NODE_HEIGHT / 2;
  const dashed = edge.when === undefined;
  const dy = to.y - from.y;
  if (Math.abs(dy) < 1) {
    const toRight = to.x >= from.x;
    const sx = toRight ? from.x + TRACE_NODE_WIDTH : from.x;
    const ex = toRight ? to.x : to.x + TRACE_NODE_WIDTH;
    const dx = Math.abs(ex - sx) * 0.5;
    const direction = toRight ? 1 : -1;
    return {
      d: `M ${sx} ${fromCy} C ${sx + dx * direction} ${fromCy} ${ex - dx * direction} ${toCy} ${ex} ${toCy}`,
      labelX: (sx + ex) / 2,
      labelY: (fromCy + toCy) / 2 - 6,
      dashed,
    };
  }
  if (dy > 0) {
    const sx = fromCx;
    const sy = from.y + TRACE_NODE_HEIGHT;
    const ex = toCx;
    const ey = to.y;
    const bend = dy * 0.45;
    return {
      d: `M ${sx} ${sy} C ${sx} ${sy + bend} ${ex} ${ey - bend} ${ex} ${ey}`,
      labelX: (sx + ex) / 2,
      labelY: (sy + ey) / 2,
      dashed,
    };
  }
  const fromRight = from.x + TRACE_NODE_WIDTH;
  const toRight = to.x + TRACE_NODE_WIDTH;
  const lane = Math.min(bounds.width - 6, Math.max(fromRight, toRight) + 14);
  const sx = fromRight;
  const sy = fromCy;
  const ex = toRight;
  const ey = toCy;
  return {
    d: `M ${sx} ${sy} C ${lane} ${sy} ${lane} ${ey} ${ex} ${ey}`,
    labelX: lane,
    labelY: (sy + ey) / 2,
    dashed,
  };
}
