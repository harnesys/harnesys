import { Fragment } from 'react';
import {
  WorkflowBreadcrumbs,
  type WorkflowDrillCrumb,
  type WorkflowDrillStep,
} from '@/features/workflows/common';
import type { WorkflowAncestor } from '@/features/workflows/library';
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';

export type RunCenterView = 'graph' | 'timeline';

export interface RunStatusBarProps {
  crumbs: readonly WorkflowDrillCrumb[];
  onNavigate: (path: readonly WorkflowDrillStep[]) => void;
  centerView: RunCenterView;
  onCenterViewChange: (view: RunCenterView) => void;
  workflowAncestors?: readonly WorkflowAncestor[];
  onOpenWorkflow?: (workflowId?: string) => void;
}

export function RunStatusBar({
  crumbs,
  onNavigate,
  centerView,
  onCenterViewChange,
  workflowAncestors,
  onOpenWorkflow,
}: RunStatusBarProps) {
  return (
    <footer
      className="flex h-6 shrink-0 select-none items-center gap-1 overflow-x-auto border-border/60 border-t bg-muted/30 px-2 text-[11px] text-muted-foreground [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      data-testid="run-status-bar"
    >
      <div className="flex min-w-0 shrink-0 items-center gap-1">
        {workflowAncestors?.map((ancestor) => (
          <Fragment key={ancestor.id}>
            <button
              type="button"
              className="max-w-40 truncate rounded px-0.5 text-[color:var(--live)] text-xs hover:bg-accent"
              data-testid={`run-ancestor-${ancestor.id}`}
              onClick={() => onOpenWorkflow?.(ancestor.id)}
            >
              {ancestor.name}
            </button>
            <span aria-hidden="true" className="text-muted-foreground/60">
              /
            </span>
          </Fragment>
        ))}
        <WorkflowBreadcrumbs crumbs={crumbs} onNavigate={onNavigate} testId="run-breadcrumbs" />
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        {centerView === 'graph' ? (
          <span className="hidden font-mono text-[10px] text-muted-foreground sm:inline">
            Enter to open container · Esc to go up
          </span>
        ) : null}
        <ToggleGroup
          variant="segment"
          size="sm"
          aria-label="Run view"
          className="h-5 p-0 data-[variant=segment]:h-5 data-[variant=segment]:p-0"
          value={[centerView]}
          onValueChange={(value) => {
            const next = value[0];
            if (next === 'graph' || next === 'timeline') {
              onCenterViewChange(next);
            }
          }}
        >
          <ToggleGroupItem
            value="graph"
            className="min-w-11 px-1.5 text-[11px]"
            data-testid="run-view-graph"
          >
            Graph
          </ToggleGroupItem>
          <ToggleGroupItem
            value="timeline"
            className="min-w-11 px-1.5 text-[11px]"
            data-testid="run-view-timeline"
          >
            Timeline
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
    </footer>
  );
}
