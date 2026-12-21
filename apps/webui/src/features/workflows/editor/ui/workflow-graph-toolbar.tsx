import { CrosshairIcon, PanelRightCloseIcon, PanelRightOpenIcon } from 'lucide-react';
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
import { useWorkflowGraphSidePanelStore } from '../model/workflow-graph-side-panel.store';

export interface WorkflowGraphToolbarProps {
  crumbs: readonly WorkflowDrillCrumb[];
  onNavigate: (path: readonly WorkflowDrillStep[]) => void;
  mode: 'canvas' | 'json';
  onModeChange: (mode: 'canvas' | 'json') => void;
  rankdir: WorkflowRankdir;
  onRankdirChange: (rankdir: WorkflowRankdir) => void;
  onAutoLayout: () => void;
  onFit?: () => void;
  onExpandAll?: () => void;
  onCollapseAll?: () => void;
  readOnly: boolean;
  liveActiveNode?: RunActiveNode | null;
  liveActiveNodeLabel?: string | null;
  followingActive?: boolean;
  onFocusActive?: () => void;
}

export function WorkflowGraphToolbar({
  crumbs,
  onNavigate,
  mode,
  onModeChange,
  rankdir,
  onRankdirChange,
  onAutoLayout,
  onFit,
  onExpandAll,
  onCollapseAll,
  readOnly,
  liveActiveNode,
  liveActiveNodeLabel,
  followingActive = true,
  onFocusActive,
}: WorkflowGraphToolbarProps) {
  const sidePanelCollapsed = useWorkflowGraphSidePanelStore((state) => state.collapsed);
  const toggleSidePanel = useWorkflowGraphSidePanelStore((state) => state.toggleCollapsed);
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
        {mode === 'canvas' ? (
          <>
            {onExpandAll === undefined ? null : (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={onExpandAll}
                data-testid="workflow-expand-all-subflows"
              >
                Expand all
              </Button>
            )}
            {onCollapseAll === undefined ? null : (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={onCollapseAll}
                data-testid="workflow-collapse-all-subflows"
              >
                Collapse all
              </Button>
            )}
            {onFit === undefined ? null : (
              <Button
                type="button"
                size="xs"
                variant="ghost"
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
              onClick={onAutoLayout}
              disabled={readOnly}
              data-testid="workflow-auto-layout"
            >
              Auto layout
            </Button>
            <Button
              type="button"
              size="xs"
              variant={rankdir === 'LR' ? 'secondary' : 'ghost'}
              aria-pressed={rankdir === 'LR'}
              onClick={() => onRankdirChange('LR')}
            >
              LR
            </Button>
            <Button
              type="button"
              size="xs"
              variant={rankdir === 'TB' ? 'secondary' : 'ghost'}
              aria-pressed={rankdir === 'TB'}
              onClick={() => onRankdirChange('TB')}
            >
              TB
            </Button>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={
                sidePanelCollapsed ? 'Show workflow side panel' : 'Hide workflow side panel'
              }
              aria-pressed={!sidePanelCollapsed}
              title={sidePanelCollapsed ? 'Show side panel' : 'Hide side panel'}
              onClick={toggleSidePanel}
              data-testid="workflow-toggle-side-panel"
            >
              {sidePanelCollapsed ? <PanelRightOpenIcon /> : <PanelRightCloseIcon />}
            </Button>
          </>
        ) : null}
        <Button
          type="button"
          size="xs"
          variant={mode === 'canvas' ? 'secondary' : 'ghost'}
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
          aria-pressed={mode === 'json'}
          onClick={() => onModeChange('json')}
          data-testid="workflow-mode-json"
        >
          JSON
        </Button>
      </div>
    </div>
  );
}
