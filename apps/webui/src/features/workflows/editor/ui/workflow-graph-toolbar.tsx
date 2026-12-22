import { CrosshairIcon } from 'lucide-react';
import {
  WorkflowBreadcrumbs,
  type WorkflowDrillCrumb,
  type WorkflowDrillStep,
  type WorkflowRankdir,
  workflowStepStatusVisual,
} from '@/features/workflows/common';
import {
  type RunActiveNode,
  runActiveNodePrefix,
} from '@/features/workflows/runs/model/run-active-node';
import { Button } from '@/shared/ui/button';
import { StatusDot } from '@/shared/ui/status-dot';

export interface WorkflowGraphToolbarProps {
  crumbs: readonly WorkflowDrillCrumb[];
  onNavigate: (path: readonly WorkflowDrillStep[]) => void;
  mode: 'canvas' | 'json';
  onExpandAll?: () => void;
  onCollapseAll?: () => void;
  liveActiveNode?: RunActiveNode | null;
  liveActiveNodeLabel?: string | null;
  followingActive?: boolean;
  onFocusActive?: () => void;
}

export function WorkflowGraphToolbar({
  crumbs,
  onNavigate,
  mode,
  onExpandAll,
  onCollapseAll,
  liveActiveNode,
  liveActiveNodeLabel,
  followingActive = true,
  onFocusActive,
}: WorkflowGraphToolbarProps) {
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-border border-b px-2.5 py-1.5">
      <WorkflowBreadcrumbs
        crumbs={crumbs}
        onNavigate={onNavigate}
        testId="workflow-graph-breadcrumbs"
      />
      <div className="ml-auto flex items-center gap-1">
        {liveActiveNode === null || liveActiveNode === undefined ? null : (
          <Button
            type="button"
            size="xs"
            variant={followingActive ? 'secondary' : 'ghost'}
            className="max-w-56 text-muted-foreground"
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
            onClick={onCollapseAll}
            data-testid="workflow-collapse-all-subflows"
          >
            Collapse all
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export interface WorkflowGraphViewToolbarProps {
  mode: 'canvas' | 'json';
  onModeChange: (mode: 'canvas' | 'json') => void;
  rankdir: WorkflowRankdir;
  onRankdirChange: (rankdir: WorkflowRankdir) => void;
  onAutoLayout: () => void;
  onFit?: () => void;
  readOnly: boolean;
}

export function WorkflowGraphViewToolbar({
  mode,
  onModeChange,
  rankdir,
  onRankdirChange,
  onAutoLayout,
  onFit,
  readOnly,
}: WorkflowGraphViewToolbarProps) {
  return (
    <div
      className="scrollbar-none pointer-events-auto absolute bottom-2 left-1/2 z-20 flex max-w-[calc(100%-1rem)] -translate-x-1/2 items-center gap-0.5 overflow-x-auto rounded-lg border border-border/80 bg-popover/95 px-1 py-0.5 shadow-md backdrop-blur-sm"
      data-testid="workflow-view-toolbar"
    >
      {mode === 'canvas' ? (
        <>
          {onFit === undefined ? null : (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="text-muted-foreground"
              onClick={onFit}
              data-testid="workflow-fit-view"
            >
              Fit
            </Button>
          )}
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="text-muted-foreground"
            onClick={onAutoLayout}
            disabled={readOnly}
            data-testid="workflow-auto-layout"
          >
            Auto layout
          </Button>
          <ToolbarDivider />
          <Button
            type="button"
            size="xs"
            variant={rankdir === 'LR' ? 'secondary' : 'ghost'}
            className="text-muted-foreground"
            aria-pressed={rankdir === 'LR'}
            onClick={() => onRankdirChange('LR')}
          >
            LR
          </Button>
          <Button
            type="button"
            size="xs"
            variant={rankdir === 'TB' ? 'secondary' : 'ghost'}
            className="text-muted-foreground"
            aria-pressed={rankdir === 'TB'}
            onClick={() => onRankdirChange('TB')}
          >
            TB
          </Button>
          <ToolbarDivider />
        </>
      ) : null}
      <Button
        type="button"
        size="xs"
        variant={mode === 'canvas' ? 'secondary' : 'ghost'}
        className="text-muted-foreground"
        aria-pressed={mode === 'canvas'}
        onClick={() => onModeChange('canvas')}
        data-testid="workflow-mode-canvas"
      >
        Graph
      </Button>
      <Button
        type="button"
        size="xs"
        variant={mode === 'json' ? 'secondary' : 'ghost'}
        className="text-muted-foreground"
        aria-pressed={mode === 'json'}
        onClick={() => onModeChange('json')}
        data-testid="workflow-mode-json"
      >
        JSON
      </Button>
    </div>
  );
}

function ToolbarDivider() {
  return <span aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 bg-border" />;
}
