import { BaseEdge, EdgeLabelRenderer, type EdgeProps, getBezierPath } from '@xyflow/react';
import { cn } from '@/shared/lib/utils';
import type { WorkflowCanvasEdge } from '../model/graph-types';
import { WORKFLOW_INLINE_DIM_OPACITY } from '../model/inline-subflow-types';
import {
  workflowEdgeDasharray,
  workflowEdgeStroke,
  workflowEdgeStrokeWidth,
} from './workflow-edge-appearance';

export function WorkflowEdgeView({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  selected,
  markerEnd,
}: EdgeProps<WorkflowCanvasEdge>) {
  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });
  const stroke = workflowEdgeStroke(data, selected);
  const active = data?.active === true;
  const dimmed = data?.dimmed === true;
  let opacity = 0.9;
  if (dimmed) {
    opacity = WORKFLOW_INLINE_DIM_OPACITY;
  } else if (data?.locked === true) {
    opacity = 0.5;
  }
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        interactionWidth={20}
        className={active ? 'workflow-edge-active' : undefined}
        style={{
          stroke,
          strokeWidth: workflowEdgeStrokeWidth(data, selected),
          strokeDasharray: workflowEdgeDasharray(data, selected),
          opacity,
        }}
      />
      {data?.label === undefined || data.label.length === 0 ? null : (
        <EdgeLabelRenderer>
          <div
            className={cn(
              'nodrag nopan pointer-events-none absolute max-w-48 truncate rounded border bg-card px-1.5 py-0.5 text-[9px] text-muted-foreground leading-tight shadow-xs',
              selected === true && 'border-sidebar-ring text-foreground',
              active && 'border-[color:var(--live)] text-foreground',
              data.tone === 'error' && 'border-destructive/40 text-destructive',
            )}
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              opacity: dimmed ? WORKFLOW_INLINE_DIM_OPACITY : undefined,
            }}
            data-testid={`workflow-edge-label-${id}`}
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
