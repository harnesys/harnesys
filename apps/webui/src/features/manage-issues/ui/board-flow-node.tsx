import type { BoardFlowNode, BoardFlowOutcomeCoverage } from '@harnesys/contracts';
import { Handle, type Node, type NodeProps, Position } from '@xyflow/react';
import { AlertTriangleIcon, UserRoundIcon } from 'lucide-react';
import { cn } from '@/shared/lib/utils';

export interface BoardFlowNodeHandle {
  id: string;
  top: number;
}

export interface BoardFlowNodeData {
  flowNode: BoardFlowNode;
  statusColor: string;
  executorLabel: string;
  cardCount: number;
  warningCount: number;
  focused: boolean;
  highlighted: boolean;
  sourceHandles: BoardFlowNodeHandle[];
  targetHandles: BoardFlowNodeHandle[];
  [key: string]: unknown;
}

export type BoardFlowCanvasNode = Node<BoardFlowNodeData, 'board-flow-node'>;

function outcomeBarClass(entry: BoardFlowOutcomeCoverage): string {
  if (entry.ruleIds.length === 0) {
    return 'bg-destructive/40';
  }
  return entry.unfiltered ? 'bg-primary/50' : 'bg-amber-500/50';
}

const CATEGORY_CLASS: Record<string, string> = {
  backlog: 'bg-muted text-muted-foreground',
  started: 'bg-primary/10 text-primary',
  finished: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  cancelled: 'bg-muted text-muted-foreground line-through',
};

export function BoardFlowNodeView({ data, selected }: NodeProps<BoardFlowCanvasNode>) {
  const {
    flowNode,
    statusColor,
    executorLabel,
    cardCount,
    warningCount,
    focused,
    highlighted,
    sourceHandles,
    targetHandles,
  } = data;
  const uncovered = flowNode.outcomes.filter((entry) => entry.ruleIds.length === 0).length;
  return (
    <div
      className={cn(
        'flex w-64 flex-col gap-1.5 rounded-lg border bg-card px-2.5 py-2 shadow-xs',
        warningCount > 0 ? 'border-amber-500/60' : 'border-border',
        selected && 'ring-1 ring-sidebar-ring',
        highlighted && 'ring-2 ring-sidebar-ring/80',
        focused && 'ring-2 ring-amber-500/70',
      )}
      data-testid={`board-flow-node-${flowNode.statusKey}`}
      title="Click to edit column settings and rules"
    >
      {targetHandles.map((handle) => (
        <Handle
          key={handle.id}
          id={handle.id}
          type="target"
          position={Position.Left}
          isConnectable={false}
          className="!size-1.5 !border-0 !bg-muted-foreground/40"
          style={{ top: `${handle.top}%` }}
        />
      ))}
      <div className="flex min-w-0 items-center gap-1.5">
        <span
          aria-hidden="true"
          className="size-2 shrink-0 rounded-full"
          style={{ backgroundColor: statusColor }}
        />
        <span className="min-w-0 truncate font-medium text-foreground text-xs">
          {flowNode.label}
        </span>
        <span className="ml-auto shrink-0 font-mono text-[9px] text-muted-foreground">
          {flowNode.statusKey}
        </span>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <span
          className={cn(
            'rounded px-1 py-0 font-medium text-[9px] uppercase',
            CATEGORY_CLASS[flowNode.category] ?? 'bg-muted text-muted-foreground',
          )}
        >
          {flowNode.category}
        </span>
        {flowNode.entry ? (
          <span className="rounded border px-1 py-0 text-[9px] text-muted-foreground uppercase">
            entry
          </span>
        ) : null}
        {warningCount > 0 ? (
          <span
            className="flex items-center gap-0.5 rounded bg-amber-500/10 px-1 py-0 font-medium text-[9px] text-amber-700 uppercase dark:text-amber-400"
            title={`${warningCount} warning${warningCount === 1 ? '' : 's'} on this column`}
          >
            <AlertTriangleIcon aria-hidden="true" className="size-2.5" />
            {warningCount}
          </span>
        ) : null}
      </div>
      <div className="flex min-w-0 items-center gap-1 text-[10px] text-muted-foreground">
        <UserRoundIcon aria-hidden="true" className="size-3 shrink-0" />
        <span
          className={cn('min-w-0 truncate', executorLabel === 'No assign rule' && 'italic')}
          title={executorLabel}
        >
          {executorLabel}
        </span>
        {cardCount > 0 ? (
          <span className="ml-auto shrink-0 rounded bg-muted px-1 font-mono text-[9px]">
            {cardCount} {cardCount === 1 ? 'card' : 'cards'}
          </span>
        ) : null}
      </div>
      {flowNode.category === 'started' ? (
        <div className="flex items-center gap-0.5">
          {flowNode.outcomes.map((entry) => (
            <span
              key={entry.outcome}
              title={
                entry.ruleIds.length === 0
                  ? `${entry.outcome}: no settle edge`
                  : `${entry.outcome}: ${entry.ruleIds.length} edge${entry.ruleIds.length === 1 ? '' : 's'}`
              }
              className={cn('h-1 flex-1 rounded-full', outcomeBarClass(entry))}
            />
          ))}
          {uncovered > 0 ? (
            <span className="ml-1 shrink-0 font-mono text-[9px] text-destructive">
              {uncovered} uncovered
            </span>
          ) : null}
        </div>
      ) : null}
      {sourceHandles.map((handle) => (
        <Handle
          key={handle.id}
          id={handle.id}
          type="source"
          position={Position.Right}
          isConnectable={false}
          className="!size-1.5 !border-0 !bg-muted-foreground/40"
          style={{ top: `${handle.top}%` }}
        />
      ))}
    </div>
  );
}
