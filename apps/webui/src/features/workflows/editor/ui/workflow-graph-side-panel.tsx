import type { WorkflowEdge, WorkflowNode, WorkflowSpec } from '@harnesys/contracts';
import type { ReactNode } from 'react';
import {
  drillPathKey,
  type WorkflowCanvasIssueInput,
  type WorkflowDrillStep,
  type WorkflowDrillTarget,
  WorkflowInspectorPortal,
} from '@/features/workflows/common';
import { Button } from '@/shared/ui/button';
import type { WorkflowAgentOption, WorkflowOption } from '../model/workflow-editor-types';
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
  visibleIssues?: readonly WorkflowCanvasIssueInput[];
  orgId?: string;
  readOnly: boolean;
  onDrill: (step: WorkflowDrillStep) => void;
  onNodeChange: (node: WorkflowNode) => void;
  onNodeDelete: () => void;
  onEdgeLabelChange: (label: string | undefined) => void;
  onEdgeDelete: () => void;
  onSelectIssue: (issue: WorkflowCanvasIssueInput) => void;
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
  visibleIssues,
  orgId,
  readOnly,
  onDrill,
  onNodeChange,
  onNodeDelete,
  onEdgeLabelChange,
  onEdgeDelete,
  onSelectIssue,
  onClearSelection,
  inlineInspector,
}: WorkflowGraphSidePanelProps) {
  const nodeIssues =
    selectedNode === null
      ? []
      : (visibleIssues ?? issues)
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
                readOnly={readOnly}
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
          <IssuesOverview spec={spec} issues={issues} onSelectIssue={onSelectIssue} />
        ) : null}
      </>
    );
  return (
    <WorkflowInspectorPortal>
      <div
        className="flex min-h-0 min-w-0 flex-1 flex-col bg-background"
        data-testid="workflow-graph-side-panel"
      >
        {content}
      </div>
    </WorkflowInspectorPortal>
  );
}
