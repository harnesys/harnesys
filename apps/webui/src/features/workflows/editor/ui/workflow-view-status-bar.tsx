import type { WorkflowDefinition, WorkflowSpec } from '@harnesys/contracts';
import { Fragment } from 'react';
import { WorkflowBreadcrumbs } from '@/features/workflows/common';
import type { WorkflowAncestor } from '@/features/workflows/library';
import type { DetailTab } from './workflow-detail-helpers';
import { WorkflowViewSwitcher } from './workflow-view-switcher';

export function WorkflowViewStatusBar({
  definition,
  spec,
  workflowAncestors,
  onOpenWorkflow,
  tab,
  onTabChange,
}: {
  definition: WorkflowDefinition;
  spec: WorkflowSpec;
  workflowAncestors?: readonly WorkflowAncestor[];
  onOpenWorkflow?: (workflowId: string) => void;
  tab: DetailTab;
  onTabChange: (tab: DetailTab) => void;
}) {
  const label = spec.meta.name || definition.name || 'Workflow';
  return (
    <footer
      className="flex h-6 shrink-0 select-none items-center gap-1 overflow-x-auto border-border/60 border-t bg-muted/30 px-2 text-[11px] text-muted-foreground [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      data-testid="workflow-view-status-bar"
    >
      <div className="flex min-w-0 shrink-0 items-center gap-1">
        {workflowAncestors?.map((ancestor) => (
          <Fragment key={ancestor.id}>
            <button
              type="button"
              className="max-w-40 truncate rounded px-0.5 text-[color:var(--live)] text-xs hover:bg-accent"
              data-testid={`workflow-ancestor-${ancestor.id}`}
              onClick={() => onOpenWorkflow?.(ancestor.id)}
            >
              {ancestor.name}
            </button>
            <span aria-hidden="true" className="text-muted-foreground/60">
              /
            </span>
          </Fragment>
        ))}
        <WorkflowBreadcrumbs
          crumbs={[{ key: 'root', label, path: [] }]}
          testId="workflow-detail-breadcrumbs"
        />
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        <WorkflowViewSwitcher tab={tab} onTabChange={onTabChange} />
      </div>
    </footer>
  );
}
