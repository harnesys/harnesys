import type { WorkflowNode } from '@harnesys/contracts';
import { Handle, Position } from '@xyflow/react';
import { cn } from '@/shared/lib/utils';
import type { WorkflowRankdir } from '../model/graph-types';
import { workflowNodeHandles } from '../model/node-handles';

export function workflowHandleClass(base: string): string {
  return cn('!size-2 !border-0', base);
}

export function WorkflowTargetHandle({
  node,
  rankdir,
  className,
  topOffset,
}: {
  node: WorkflowNode;
  rankdir: WorkflowRankdir;
  className: string;
  topOffset?: number;
}) {
  if (node.type === 'start') {
    return null;
  }
  const position = rankdir === 'TB' ? Position.Top : Position.Left;
  const style = rankdir === 'LR' && topOffset !== undefined ? { top: topOffset } : undefined;
  return (
    <Handle
      type="target"
      position={position}
      className={workflowHandleClass(className)}
      style={style}
    />
  );
}

export function WorkflowSourceHandles({
  node,
  rankdir,
  handleClassName,
  layout = 'flow',
}: {
  node: WorkflowNode;
  rankdir: WorkflowRankdir;
  handleClassName: string;
  /** `frame` positions ports on the right edge of an expanded inline subflow frame. */
  layout?: 'flow' | 'frame';
}) {
  const handles = workflowNodeHandles(node);
  if (handles.length === 0) {
    return null;
  }
  if (layout === 'frame') {
    return (
      <div
        className={cn(
          'absolute z-10 flex items-center gap-1',
          rankdir === 'TB'
            ? 'bottom-0 left-1/2 translate-x-[-50%] translate-y-1/2 flex-row'
            : 'top-1/2 right-0 translate-x-1/2 -translate-y-1/2 flex-col',
        )}
      >
        {handles.map((handle) => (
          <span
            key={handle.id}
            className="relative inline-flex items-center gap-1 rounded border bg-card/95 px-1 font-mono text-[9px] text-muted-foreground shadow-xs"
            data-testid={`workflow-node-handle-${handle.id}`}
          >
            {handle.label}
            <Handle
              id={handle.id}
              type="source"
              position={rankdir === 'TB' ? Position.Bottom : Position.Right}
              className={workflowHandleClass(handleClassName)}
            />
          </span>
        ))}
      </div>
    );
  }
  if (rankdir === 'TB') {
    return (
      <div className="flex flex-wrap items-center justify-end gap-2 border-border/60 border-t px-2 pt-1 pb-2">
        {handles.map((handle) => (
          <span
            key={handle.id}
            className="relative inline-flex items-center gap-1 font-mono text-[9px] text-muted-foreground"
            data-testid={`workflow-node-handle-${handle.id}`}
          >
            {handle.label}
            <Handle
              id={handle.id}
              type="source"
              position={Position.Bottom}
              className={workflowHandleClass(handleClassName)}
            />
          </span>
        ))}
      </div>
    );
  }
  return (
    <div className="flex flex-col border-border/60 border-t">
      {handles.map((handle) => (
        <div
          key={handle.id}
          className="relative flex items-center justify-end pr-2.5"
          data-testid={`workflow-node-handle-${handle.id}`}
        >
          <span className="font-mono text-[9px] text-muted-foreground">{handle.label}</span>
          <Handle
            id={handle.id}
            type="source"
            position={Position.Right}
            className={workflowHandleClass(handleClassName)}
          />
        </div>
      ))}
    </div>
  );
}
