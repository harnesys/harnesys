import { BaseEdge, type Edge, EdgeLabelRenderer, type EdgeProps, Position } from '@xyflow/react';
import { pathThrough, pointAlong } from '@/features/manage-agent/model/agent-graph-edge-path';
import { cn } from '@/shared/lib/utils';
import type { BoardFlowEdgeTone } from '../model/board-flow';
import { type BoardFlowRoute, boardRoutePoints } from '../model/board-flow-routing';

export interface BoardFlowEdgeData {
  label: string;
  labelAt: number;
  route: BoardFlowRoute;
  tone: BoardFlowEdgeTone;
  disabled: boolean;
  retry: boolean;
  warned: boolean;
  focused: boolean;
  highlighted: boolean;
  [key: string]: unknown;
}

export type BoardFlowCanvasEdge = Edge<BoardFlowEdgeData, 'board-flow-edge'>;

function edgeStroke(selected: boolean | undefined, data: BoardFlowEdgeData | undefined): string {
  if (selected) {
    return 'var(--sidebar-ring)';
  }
  if (data?.highlighted === true) {
    return 'var(--sidebar-ring)';
  }
  if (data?.focused === true || data?.warned === true) {
    return '#f59e0b';
  }
  if (data?.disabled === true) {
    return 'var(--muted-foreground)';
  }
  if (data?.tone === 'success') {
    return 'var(--flow-edge-success)';
  }
  return data?.tone === 'failure' ? 'var(--flow-edge-failure)' : 'var(--flow-edge-mixed)';
}

function edgeStrokeWidth(
  selected: boolean | undefined,
  data: BoardFlowEdgeData | undefined,
): number {
  if (selected || data?.focused === true || data?.highlighted === true) {
    return 2.2;
  }
  return data?.warned === true ? 1.8 : 1.3;
}

function dashArrayOf(
  selected: boolean | undefined,
  data: BoardFlowEdgeData | undefined,
): string | undefined {
  if (selected === true) {
    return undefined;
  }
  if (data?.disabled === true) {
    return '5 4';
  }
  if (data?.retry === true) {
    return '2 3';
  }
  return '6 4';
}

export function BoardFlowEdgeView({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  data,
  selected,
  markerEnd,
}: EdgeProps<BoardFlowCanvasEdge>) {
  const vertical = sourcePosition === Position.Bottom || sourcePosition === Position.Top;
  const route: BoardFlowRoute = data?.route ?? { kind: 'straight' };
  const points = boardRoutePoints(
    { x: sourceX, y: sourceY },
    { x: targetX, y: targetY },
    route,
    vertical,
  );
  const path = pathThrough(points);
  const labelPoint = pointAlong(points, data?.labelAt ?? 0.5);
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        style={{
          strokeWidth: edgeStrokeWidth(selected, data),
          stroke: edgeStroke(selected, data),
          strokeDasharray: dashArrayOf(selected, data),
          opacity: data?.disabled ? 0.5 : 0.9,
        }}
      />
      <path d={path} fill="none" stroke="transparent" strokeWidth={18} />
      {data?.label ? (
        <EdgeLabelRenderer>
          <div
            className={cn(
              'nodrag nopan pointer-events-none absolute max-w-52 truncate rounded border bg-card px-1.5 py-0.5 text-[9px] text-muted-foreground leading-tight shadow-xs',
              selected && 'border-sidebar-ring text-foreground',
              data.disabled && 'opacity-60',
            )}
            style={{
              transform: `translate(-50%, -50%) translate(${labelPoint.x}px, ${labelPoint.y}px)`,
            }}
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
}
