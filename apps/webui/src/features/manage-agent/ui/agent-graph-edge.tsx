import { BaseEdge, EdgeLabelRenderer, type EdgeProps, Position, useReactFlow } from '@xyflow/react';
import { memo, type PointerEvent, useRef, useState } from 'react';
import { cn } from '@/shared/lib/utils';
import type { AgentGraphFlowEdge, AgentGraphFlowEdgeData } from '../model/agent-graph-document';
import {
  backEdgePoints,
  EDGE_GAP,
  type Point,
  parallelPoints,
  pathThrough,
  pointAlong,
  straightPoints,
  viaPoints,
} from '../model/agent-graph-edge-path';
import { GRAPH_NODE_HEIGHT, GRAPH_NODE_WIDTH, LANE_CLEARANCE } from '../model/agent-graph-layout';
import { useEdgeActions } from './agent-graph-edge-actions';

const FALLBACK_STROKE = { strokeDasharray: '5 4' };
const SELECTED_STROKE = { stroke: 'var(--sidebar-ring)', strokeWidth: 2 };
const LABEL_LIMIT = 30;
interface DragOrigin {
  start: Point;
  label: Point;
}
function edgePoints(
  source: Point,
  target: Point,
  data: AgentGraphFlowEdgeData | undefined,
  vertical: boolean,
): Point[] {
  const route = data?.route;
  if (data?.label !== undefined) {
    return viaPoints(source, target, data.label, vertical);
  }
  if (route?.kind === 'back') {
    const lane = (vertical ? GRAPH_NODE_WIDTH : GRAPH_NODE_HEIGHT) / 2 + LANE_CLEARANCE;
    return backEdgePoints(source, target, { side: route.side, lane, gap: EDGE_GAP, vertical });
  }
  if (route?.kind === 'parallel') {
    return parallelPoints(source, target, { ...route, gap: EDGE_GAP, vertical });
  }
  return straightPoints(source, target, vertical);
}
function AgentGraphEdgeInner({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  markerEnd,
  data,
  selected,
}: EdgeProps<AgentGraphFlowEdge>) {
  const { screenToFlowPosition } = useReactFlow();
  const actions = useEdgeActions();
  const [dragging, setDragging] = useState(false);
  const drag = useRef<DragOrigin | null>(null);
  const source = { x: sourceX, y: sourceY };
  const target = { x: targetX, y: targetY };
  const vertical = sourcePosition === Position.Bottom || sourcePosition === Position.Top;
  const points = edgePoints(source, target, data, vertical);
  const when = data?.when;
  const labelKey = data?.labelKey;
  const label: Point = data?.label ?? pointAlong(points, data?.labelAt ?? 0.5);
  const style = {
    ...(when ? {} : FALLBACK_STROKE),
    ...(selected || dragging ? SELECTED_STROKE : {}),
  };
  const onLabelPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (labelKey === undefined) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      start: screenToFlowPosition({ x: event.clientX, y: event.clientY }),
      label,
    };
    setDragging(true);
  };
  const onLabelPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const origin = drag.current;
    if (origin === null || labelKey === undefined) {
      return;
    }
    const current = screenToFlowPosition({ x: event.clientX, y: event.clientY });
    actions.moveLabel(labelKey, {
      x: origin.label.x + current.x - origin.start.x,
      y: origin.label.y + current.y - origin.start.y,
    });
  };
  const onLabelPointerUp = () => {
    drag.current = null;
    setDragging(false);
  };
  return (
    <>
      <BaseEdge id={id} path={pathThrough(points)} markerEnd={markerEnd} style={style} />
      {when ? (
        <EdgeLabelRenderer>
          <button
            type="button"
            className={cn(
              'nodrag nopan absolute rounded px-1.5 py-0.5 text-left font-mono text-[9px] ring-1',
              dragging ? 'cursor-grabbing' : 'cursor-grab',
              selected || dragging
                ? 'bg-popover text-[color:var(--sidebar-ring)] ring-[color:var(--sidebar-ring)]'
                : 'bg-popover text-muted-foreground ring-border/70',
            )}
            title={`${when}\nDrag to move the label; the edge follows`}
            style={{
              transform: `translate(-50%, -50%) translate(${label.x}px, ${label.y}px)`,
              pointerEvents: 'all',
            }}
            onClick={(event) => {
              event.stopPropagation();
              actions.select(id);
            }}
            onPointerDown={onLabelPointerDown}
            onPointerMove={onLabelPointerMove}
            onPointerUp={onLabelPointerUp}
            onPointerCancel={onLabelPointerUp}
          >
            {when.length > LABEL_LIMIT ? `${when.slice(0, LABEL_LIMIT - 1)}…` : when}
          </button>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
}
export const AgentGraphEdge = memo(AgentGraphEdgeInner);
