import type { GraphNodePosition } from './agent-graph-document';

export type Point = GraphNodePosition;
export interface LaneOptions {
  gap: number;
  vertical: boolean;
}
export const EDGE_GAP = 28;
const CORNER_RADIUS = 8;
const PARALLEL_SPACING = 24;

function toward(from: Point, to: Point, distance: number): Point {
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  return {
    x: from.x + ((to.x - from.x) / length) * distance,
    y: from.y + ((to.y - from.y) / length) * distance,
  };
}
export function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}
function dedupe(raw: Point[]): Point[] {
  return raw.filter(
    (point, index) => index === 0 || point.x !== raw[index - 1]?.x || point.y !== raw[index - 1]?.y,
  );
}
function polylineLength(points: Point[]): number {
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const from = points[i];
    const to = points[i + 1];
    if (from && to) {
      total += distance(from, to);
    }
  }
  return total;
}
export function pointAlong(raw: Point[], fraction: number): Point {
  const points = dedupe(raw);
  let remaining = polylineLength(points) * fraction;
  for (let i = 0; i < points.length - 1; i++) {
    const from = points[i];
    const to = points[i + 1];
    if (!from || !to) {
      continue;
    }
    const length = distance(from, to);
    if (remaining <= length) {
      return toward(from, to, remaining);
    }
    remaining -= length;
  }
  return points[points.length - 1] ?? { x: 0, y: 0 };
}
export function pathThrough(raw: Point[]): string {
  const points = dedupe(raw);
  const first = points[0];
  if (points.length < 2 || !first) {
    return '';
  }
  let path = `M${first.x} ${first.y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const previous = points[i - 1] ?? points[i];
    const corner = points[i];
    const next = points[i + 1];
    if (!corner || !next) {
      continue;
    }
    const radius = Math.min(
      CORNER_RADIUS,
      distance(previous, corner) / 2,
      distance(corner, next) / 2,
    );
    const entry = toward(corner, previous, radius);
    const exit = toward(corner, next, radius);
    path += ` L${entry.x} ${entry.y} Q${corner.x} ${corner.y} ${exit.x} ${exit.y}`;
  }
  const last = points[points.length - 1];
  return `${path} L${last?.x} ${last?.y}`;
}
export function viaPoints(source: Point, target: Point, at: Point, vertical: boolean): Point[] {
  if (vertical) {
    return [
      source,
      { x: source.x, y: at.y },
      { x: at.x, y: at.y },
      { x: at.x, y: target.y },
      target,
    ];
  }
  return [source, { x: at.x, y: source.y }, { x: at.x, y: at.y }, { x: target.x, y: at.y }, target];
}
export function straightPoints(source: Point, target: Point, vertical: boolean): Point[] {
  if (vertical) {
    const y = (source.y + target.y) / 2;
    return [source, { x: source.x, y }, { x: target.x, y }, target];
  }
  const x = (source.x + target.x) / 2;
  return [source, { x, y: source.y }, { x, y: target.y }, target];
}
export function backEdgePoints(
  source: Point,
  target: Point,
  options: LaneOptions & { side: -1 | 1; lane: number },
): Point[] {
  const { side, lane, gap, vertical } = options;
  if (vertical) {
    const laneX = source.x + side * lane;
    const top = target.y - gap;
    const bottom = source.y + gap;
    return [
      source,
      { x: source.x, y: bottom },
      { x: laneX, y: bottom },
      { x: laneX, y: top },
      { x: target.x, y: top },
      target,
    ];
  }
  const laneY = source.y + side * lane;
  const left = target.x - gap;
  const right = source.x + gap;
  return [
    source,
    { x: right, y: source.y },
    { x: right, y: laneY },
    { x: left, y: laneY },
    { x: left, y: target.y },
    target,
  ];
}
export function parallelPoints(
  source: Point,
  target: Point,
  options: LaneOptions & { index: number; count: number },
): Point[] {
  const { index, count, gap, vertical } = options;
  const shift = (index - (count - 1) / 2) * PARALLEL_SPACING;
  const straight = straightPoints(source, target, vertical);
  if (vertical && source.x !== target.x) {
    straight[1] = { x: source.x, y: (straight[1]?.y ?? 0) + shift };
    straight[2] = { x: target.x, y: (straight[2]?.y ?? 0) + shift };
    return straight;
  }
  if (!vertical && source.y !== target.y) {
    straight[1] = { x: (straight[1]?.x ?? 0) + shift, y: source.y };
    straight[2] = { x: (straight[2]?.x ?? 0) + shift, y: target.y };
    return straight;
  }
  const side: -1 | 1 = index % 2 === 0 ? -1 : 1;
  return backEdgePoints(source, target, {
    side,
    lane: 48 + PARALLEL_SPACING * Math.floor(index / 2),
    gap,
    vertical,
  });
}
