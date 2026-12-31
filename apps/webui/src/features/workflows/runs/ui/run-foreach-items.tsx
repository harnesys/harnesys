import { WORKFLOW_STEP_STATUSES } from '@harnesys/contracts';
import { SearchIcon } from 'lucide-react';
import { useState } from 'react';
import {
  formatWorkflowDuration,
  VirtualList,
  WorkflowForeachProgress,
  WorkflowStepStatusBadge,
  workflowStepStatusVisual,
} from '@/features/workflows/common';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import type { RunForeachItem, RunForeachStatusFilter } from '../model/run-items';
import { filterForeachItems, formatForeachItemDetail } from '../model/run-items';

export interface RunForeachItemsPanelProps {
  title: string;
  items: readonly RunForeachItem[];
  selectedIndex: number | null;
  progress: { done: number; total: number; failed: number; running: number } | null;
  onSelect: (index: number | null) => void;
}

const ROW_HEIGHT = 56;

export function RunForeachItemsPanel({
  title,
  items,
  selectedIndex,
  progress,
  onSelect,
}: RunForeachItemsPanelProps) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<RunForeachStatusFilter>('all');
  const filtered = filterForeachItems(items, query, status);
  const actualIndexes = filtered.map((item) => item.index);
  return (
    <aside
      className="flex min-h-0 w-64 shrink-0 flex-col border-border border-r bg-background/60"
      aria-label={`${title} items`}
      data-testid="run-foreach-items-panel"
    >
      <div className="flex shrink-0 flex-col gap-2 border-border border-b p-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate font-medium text-xs">{title}</span>
          <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
            {items.length}
          </span>
        </div>
        {progress === null ? null : <WorkflowForeachProgress progress={progress} />}
        <div className="relative">
          <SearchIcon
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2 size-3 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            value={query}
            placeholder="Filter items…"
            aria-label="Filter items"
            className="h-7 pl-7 text-xs"
            data-testid="run-foreach-search"
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="flex items-center gap-1.5">
          <Select
            value={status}
            onValueChange={(value) => setStatus(value as RunForeachStatusFilter)}
          >
            <SelectTrigger
              size="sm"
              className="min-w-0 flex-1 text-xs"
              data-testid="run-foreach-status-filter"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {WORKFLOW_STEP_STATUSES.map((value) => (
                <SelectItem key={value} value={value}>
                  {workflowStepStatusVisual(value).label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {selectedIndex === null ? null : (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              data-testid="run-foreach-aggregate"
              onClick={() => onSelect(null)}
            >
              All
            </Button>
          )}
        </div>
      </div>
      <VirtualList
        items={filtered}
        itemHeight={ROW_HEIGHT}
        ariaLabel={`${title} items`}
        className="min-h-0 flex-1"
        itemClassName="border-border/50 border-b"
        testId="run-foreach-items"
        getKey={(item) => item.index}
        selectedIndex={selectedIndex === null ? -1 : actualIndexes.indexOf(selectedIndex)}
        onSelect={(item) => onSelect(item.index)}
        emptyState={
          <p className="p-3 text-muted-foreground text-xs" data-testid="run-foreach-empty">
            {items.length === 0 ? 'No items recorded yet.' : 'No items match this filter.'}
          </p>
        }
        renderItem={(item, _index, state) => {
          return (
            <button
              type="button"
              className={cn(
                'flex h-full w-full min-w-0 flex-col justify-center gap-1 px-2.5 text-left outline-none hover:bg-accent/50 focus-visible:bg-accent',
                state.selected && 'bg-accent',
              )}
              data-testid={`run-foreach-item-${item.index}`}
              data-item-index={item.index}
              data-status={item.status}
              onClick={() => onSelect(item.index)}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-mono text-[11px]">{item.label}</span>
                <WorkflowStepStatusBadge status={item.status} />
              </div>
              <div className="flex min-w-0 items-center justify-between gap-2 text-[10px] text-muted-foreground">
                <span className="truncate">{formatForeachItemDetail(item)}</span>
                {item.durationMs === null ? null : (
                  <span className="shrink-0 font-mono tabular-nums">
                    {formatWorkflowDuration(item.durationMs)}
                  </span>
                )}
              </div>
            </button>
          );
        }}
      />
    </aside>
  );
}
