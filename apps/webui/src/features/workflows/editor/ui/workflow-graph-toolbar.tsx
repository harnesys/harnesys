import { PanelRightCloseIcon, PanelRightOpenIcon } from 'lucide-react';
import {
  WorkflowBreadcrumbs,
  type WorkflowDrillCrumb,
  type WorkflowDrillStep,
  type WorkflowRankdir,
} from '@/features/workflows/common';
import { Button } from '@/shared/ui/button';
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
