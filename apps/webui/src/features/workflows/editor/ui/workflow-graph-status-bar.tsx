import { CrosshairIcon } from 'lucide-react';
import { Fragment } from 'react';
import {
  WorkflowBreadcrumbs,
  type WorkflowDrillCrumb,
  type WorkflowDrillStep,
  workflowStepStatusVisual,
} from '@/features/workflows/common';
import type { WorkflowAncestor } from '@/features/workflows/library';
import {
  type RunActiveNode,
  runActiveNodePrefix,
} from '@/features/workflows/runs/model/run-active-node';
import { Button } from '@/shared/ui/button';
import { StatusDot } from '@/shared/ui/status-dot';
import type { DetailTab } from './workflow-detail-helpers';
import { WorkflowViewSwitcher } from './workflow-view-switcher';

export interface WorkflowGraphStatusBarProps {
  crumbs: readonly WorkflowDrillCrumb[];
  onNavigate: (path: readonly WorkflowDrillStep[]) => void;
  mode: 'canvas' | 'json';
  onExpandAll?: () => void;
  onCollapseAll?: () => void;
  liveActiveNode?: RunActiveNode | null;
  liveActiveNodeLabel?: string | null;
  followingActive?: boolean;
  onFocusActive?: () => void;
  nodeCount: number;
  edgeCount: number;
  errorCount: number;
  warningCount: number;
  onShowOverview?: () => void;
  workflowAncestors?: readonly WorkflowAncestor[];
  onOpenWorkflow?: (workflowId: string) => void;
  tab: DetailTab;
  onTabChange: (tab: DetailTab) => void;
}

export function WorkflowGraphStatusBar({
  crumbs,
  onNavigate,
  mode,
  onExpandAll,
  onCollapseAll,
  liveActiveNode,
  liveActiveNodeLabel,
  followingActive = true,
  onFocusActive,
  nodeCount,
  edgeCount,
  errorCount,
  warningCount,
  onShowOverview,
  workflowAncestors,
  onOpenWorkflow,
  tab,
  onTabChange,
}: WorkflowGraphStatusBarProps) {
  return (
    <footer
      className="flex h-6 shrink-0 select-none items-center gap-1 overflow-x-auto border-border/60 border-t bg-muted/30 px-2 text-[11px] text-muted-foreground [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      data-testid="workflow-graph-status-bar"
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
          crumbs={crumbs}
          onNavigate={onNavigate}
          testId="workflow-graph-breadcrumbs"
        />
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        {liveActiveNode === null || liveActiveNode === undefined ? null : (
          <Button
            type="button"
            size="xs"
            variant={followingActive ? 'secondary' : 'ghost'}
            className="h-5 max-w-56 px-1.5 text-[11px] text-muted-foreground"
            aria-pressed={followingActive}
            aria-label={`${runActiveNodePrefix(liveActiveNode)}: ${liveActiveNodeLabel ?? liveActiveNode.nodeId}. Center on active node`}
            title={
              followingActive
                ? 'Following the active node — click to center'
                : 'Follow active node — click to resume'
            }
            data-testid="workflow-active-node"
            data-active-node-id={liveActiveNode.nodeId}
            data-active-kind={liveActiveNode.kind}
            data-status={liveActiveNode.status ?? 'none'}
            data-following={followingActive ? 'true' : 'false'}
            onClick={onFocusActive}
          >
            {followingActive ? (
              <CrosshairIcon aria-hidden="true" />
            ) : (
              <StatusDot
                tone={
                  liveActiveNode.status === undefined
                    ? 'idle'
                    : workflowStepStatusVisual(liveActiveNode.status).tone
                }
                label={liveActiveNodeLabel ?? liveActiveNode.nodeId}
              />
            )}
            <span className="truncate" data-testid="workflow-active-node-label">
              {runActiveNodePrefix(liveActiveNode)}: {liveActiveNodeLabel ?? liveActiveNode.nodeId}
            </span>
          </Button>
        )}
        {mode === 'canvas' && onExpandAll !== undefined ? (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="h-5 px-1.5 text-[11px] text-muted-foreground"
            onClick={onExpandAll}
            data-testid="workflow-expand-all-subflows"
          >
            Expand all
          </Button>
        ) : null}
        {mode === 'canvas' && onCollapseAll !== undefined ? (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="h-5 px-1.5 text-[11px] text-muted-foreground"
            onClick={onCollapseAll}
            data-testid="workflow-collapse-all-subflows"
          >
            Collapse all
          </Button>
        ) : null}
        <span aria-hidden="true" className="mx-0.5 h-3 w-px shrink-0 bg-border/70" />
        <span className="shrink-0 px-1 tabular-nums" data-testid="workflow-graph-counts">
          {nodeCount} nodes · {edgeCount} edges
        </span>
        <ValidationCounts
          errorCount={errorCount}
          warningCount={warningCount}
          onShowOverview={onShowOverview}
        />
        <span aria-hidden="true" className="mx-0.5 h-3 w-px shrink-0 bg-border/70" />
        <WorkflowViewSwitcher tab={tab} onTabChange={onTabChange} />
      </div>
    </footer>
  );
}

function ValidationCounts({
  errorCount,
  warningCount,
  onShowOverview,
}: {
  errorCount: number;
  warningCount: number;
  onShowOverview?: () => void;
}) {
  const errorLabel = `${errorCount} error${errorCount === 1 ? '' : 's'}`;
  const warningLabel = `${warningCount} warning${warningCount === 1 ? '' : 's'}`;
  if (onShowOverview === undefined) {
    return (
      <>
        {errorCount > 0 ? (
          <span
            className="shrink-0 px-1 text-destructive tabular-nums"
            data-testid="workflow-graph-errors"
          >
            {errorLabel}
          </span>
        ) : null}
        {warningCount > 0 ? (
          <span
            className="shrink-0 px-1 text-status-warn tabular-nums"
            data-testid="workflow-graph-warnings"
          >
            {warningLabel}
          </span>
        ) : null}
      </>
    );
  }
  const hasCounts = errorCount > 0 || warningCount > 0;
  return (
    <>
      {errorCount > 0 ? (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="h-5 shrink-0 px-1 text-[11px] text-destructive tabular-nums"
          title="Show validation overview"
          data-testid="workflow-graph-errors"
          onClick={onShowOverview}
        >
          {errorLabel}
        </Button>
      ) : null}
      {warningCount > 0 ? (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="h-5 shrink-0 px-1 text-[11px] text-status-warn tabular-nums"
          title="Show validation overview"
          data-testid="workflow-graph-warnings"
          onClick={onShowOverview}
        >
          {warningLabel}
        </Button>
      ) : null}
      {hasCounts ? null : (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="h-5 shrink-0 px-1 text-[11px] text-muted-foreground"
          title="Show validation overview"
          data-testid="workflow-graph-valid"
          onClick={onShowOverview}
        >
          Valid
        </Button>
      )}
    </>
  );
}
