import type { WorkflowGraph } from '@harnesys/contracts';
import { SearchIcon } from 'lucide-react';
import { useState } from 'react';
import type { WorkflowNodeOverlay } from '@/features/workflows/common';
import {
  VirtualList,
  WorkflowStepStatusBadge,
  workflowNodeLabel,
} from '@/features/workflows/common';
import { cn } from '@/shared/lib/utils';
import { Input } from '@/shared/ui/input';
import { filterGraphNodes } from '../model/run-list';

export interface RunGraphNodeListProps {
  graph: WorkflowGraph;
  overlays: Readonly<Record<string, WorkflowNodeOverlay>>;
  selectedNodeId: string | null;
  onSelect: (nodeId: string) => void;
  onDrill?: (nodeId: string) => void;
}

export function RunGraphNodeList({
  graph,
  overlays,
  selectedNodeId,
  onSelect,
  onDrill,
}: RunGraphNodeListProps) {
  const [query, setQuery] = useState('');
  const statuses: Record<string, string | undefined> = {};
  for (const [nodeId, overlay] of Object.entries(overlays)) {
    statuses[nodeId] = overlay.status;
  }
  const entries = filterGraphNodes(graph, statuses, query);
  const selectedIndex = entries.findIndex((entry) => entry.node.id === selectedNodeId);
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="run-graph-list">
      <div className="relative shrink-0 border-border border-b p-2">
        <SearchIcon
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-4 size-3 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          value={query}
          placeholder="Filter nodes…"
          aria-label="Filter graph nodes"
          className="h-7 pl-7 text-xs"
          data-testid="run-graph-search"
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <VirtualList
        items={entries}
        itemHeight={56}
        ariaLabel="Workflow graph nodes"
        className="min-h-0 flex-1"
        itemClassName="border-border/50 border-b"
        testId="run-graph-nodes"
        getKey={(entry) => entry.node.id}
        selectedIndex={selectedIndex}
        activeIndex={selectedIndex >= 0 ? selectedIndex : undefined}
        onSelect={(entry) => onSelect(entry.node.id)}
        emptyState={
          <p className="p-3 text-muted-foreground text-xs">No nodes match this filter.</p>
        }
        renderItem={(entry, _index, state) => {
          const overlay = overlays[entry.node.id];
          const drillable =
            entry.node.type === 'parallel' ||
            entry.node.type === 'foreach' ||
            entry.node.type === 'loop';
          return (
            <div
              className={cn(
                'flex h-full min-w-0 items-center gap-2 px-2.5',
                state.selected && 'bg-accent',
              )}
              data-testid={`run-graph-node-row-${entry.node.id}`}
              data-node-id={entry.node.id}
              data-status={overlay?.status ?? 'none'}
            >
              <button
                type="button"
                className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 text-left outline-none focus-visible:underline"
                onClick={() => onSelect(entry.node.id)}
                onDoubleClick={() => {
                  if (drillable) {
                    onDrill?.(entry.node.id);
                  }
                }}
              >
                <span className="truncate font-medium text-xs">
                  {workflowNodeLabel(entry.node)}
                </span>
                <span className="truncate font-mono text-[10px] text-muted-foreground">
                  {entry.node.type}:{entry.node.id}
                </span>
              </button>
              {overlay?.status === undefined ? null : (
                <WorkflowStepStatusBadge status={overlay.status} />
              )}
              {drillable && onDrill !== undefined ? (
                <button
                  type="button"
                  className="shrink-0 rounded border px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent"
                  data-testid={`run-graph-node-drill-${entry.node.id}`}
                  onClick={() => onDrill(entry.node.id)}
                >
                  Open
                </button>
              ) : null}
            </div>
          );
        }}
      />
    </div>
  );
}
