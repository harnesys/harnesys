import type { WorkflowEdge, WorkflowNode, WorkflowSpec } from '@harnesys/contracts';
import type { ReactNode } from 'react';
import {
  drillPathKey,
  type WorkflowCanvasIssueInput,
  type WorkflowDrillStep,
  type WorkflowDrillTarget,
} from '@/features/workflows/common';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { useWorkflowGraphSidePanel } from '../model/use-workflow-graph-side-panel';
import type { WorkflowAgentOption, WorkflowOption } from '../model/workflow-editor-types';
import { useWorkflowGraphSidePanelStore } from '../model/workflow-graph-side-panel.store';
import { EdgeInspector, IssuesOverview } from './workflow-graph-panels';
import { WorkflowNodeInspector } from './workflow-node-inspector';

export interface WorkflowGraphSidePanelProps {
  spec: WorkflowSpec;
  selectedNode: WorkflowNode | null;
  selectedEdge: WorkflowEdge | null;
  drillTargets: readonly WorkflowDrillTarget[];
  variables: readonly string[];
  agents: readonly WorkflowAgentOption[];
  workflowOptions: readonly WorkflowOption[];
  issues: readonly WorkflowCanvasIssueInput[];
  graphNodes: readonly { id: string }[];
  orgId?: string;
  readOnly: boolean;
  onDrill: (step: WorkflowDrillStep) => void;
  onNodeChange: (node: WorkflowNode) => void;
  onNodeDelete: () => void;
  onEdgeLabelChange: (label: string | undefined) => void;
  onEdgeDelete: () => void;
  onSelectNode: (nodeId: string) => void;
  onClearSelection: () => void;
  /** Replaces the regular panels for read-only inline child selections. */
  inlineInspector?: ReactNode;
}

export function WorkflowGraphSidePanel({
  spec,
  selectedNode,
  selectedEdge,
  drillTargets,
  variables,
  agents,
  workflowOptions,
  issues,
  graphNodes,
  orgId,
  readOnly,
  onDrill,
  onNodeChange,
  onNodeDelete,
  onEdgeLabelChange,
  onEdgeDelete,
  onSelectNode,
  onClearSelection,
  inlineInspector,
}: WorkflowGraphSidePanelProps) {
  const collapsed = useWorkflowGraphSidePanelStore((state) => state.collapsed);
  const panel = useWorkflowGraphSidePanel();
  if (collapsed) {
    return null;
  }
  const nodeIssues =
    selectedNode === null
      ? []
      : issues
          .filter((issue) => issue.nodeId === selectedNode.id)
          .map((issue) => ({
            message: issue.message,
            severity: issue.severity ?? 'error',
          }));
  const content =
    inlineInspector !== undefined ? (
      inlineInspector
    ) : (
      <>
        {selectedNode === null ? null : (
          <>
            {drillTargets.length > 0 ? (
              <div className="flex shrink-0 flex-col gap-1 border-border border-b px-2.5 py-2">
                <span className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
                  Nested graphs
                </span>
                <div className="flex flex-wrap gap-1">
                  {drillTargets.map((target) => (
                    <Button
                      key={drillPathKey([target.step])}
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => onDrill(target.step)}
                      data-testid={`workflow-drill-${target.step.nodeId}-${target.step.branchId ?? 'body'}`}
                    >
                      Open {target.label}
                    </Button>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="flex min-h-0 flex-1 flex-col">
              <WorkflowNodeInspector
                key={selectedNode.id}
                node={selectedNode}
                spec={spec}
                variables={variables}
                agents={agents}
                workflowOptions={workflowOptions}
                issues={nodeIssues}
                {...(orgId === undefined ? {} : { orgId })}
                onChange={(next) => {
                  if (!readOnly) {
                    onNodeChange(next);
                  }
                }}
                onDelete={() => {
                  if (!readOnly) {
                    onNodeDelete();
                  }
                }}
                onClose={onClearSelection}
              />
            </div>
          </>
        )}
        {selectedNode === null && selectedEdge !== null ? (
          <EdgeInspector
            edgeId={selectedEdge.id}
            label={selectedEdge.label}
            from={selectedEdge.from}
            to={selectedEdge.to}
            fromHandle={selectedEdge.fromHandle}
            readOnly={readOnly}
            onChangeLabel={onEdgeLabelChange}
            onDelete={onEdgeDelete}
            onClose={onClearSelection}
          />
        ) : null}
        {selectedNode === null && selectedEdge === null ? (
          <IssuesOverview
            issues={issues}
            graph={{ nodes: graphNodes }}
            onSelectNode={onSelectNode}
          />
        ) : null}
      </>
    );
  return (
    <div
      className={cn('flex min-h-0 shrink-0', panel.isResizing && 'select-none')}
      style={{ width: panel.width }}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: interactive splitter must be a focusable separator */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize workflow side panel"
        aria-valuemin={panel.minWidth}
        aria-valuemax={panel.maxWidth}
        aria-valuenow={Math.round(panel.width)}
        tabIndex={0}
        title="Drag to resize · double-click to reset"
        data-testid="workflow-graph-side-panel-resizer"
        className="group relative w-1.5 shrink-0 touch-none outline-none focus-visible:bg-accent"
        style={{ cursor: 'col-resize' }}
        onPointerDown={panel.onPointerDown}
        onPointerMove={panel.onPointerMove}
        onPointerUp={panel.onPointerUp}
        onPointerCancel={panel.onPointerCancel}
        onKeyDown={panel.onKeyDown}
        onDoubleClick={panel.onDoubleClick}
      >
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border transition-colors',
            panel.isResizing ? 'bg-foreground/50' : 'group-hover:bg-foreground/25',
          )}
        />
      </div>
      <aside
        className="flex min-h-0 min-w-0 flex-1 flex-col border-border border-l bg-background/60"
        data-testid="workflow-graph-side-panel"
      >
        {content}
      </aside>
    </div>
  );
}

/** Kept here so callers don't need to import the editor model just for a breadcrumb label. */
export function sidePanelDrillKey(drillPath: readonly WorkflowDrillStep[]): string {
  return drillPathKey(drillPath);
}
