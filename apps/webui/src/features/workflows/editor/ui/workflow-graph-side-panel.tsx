import type { WorkflowEdge, WorkflowNode, WorkflowSpec } from '@harnesys/contracts';
import type { ReactNode } from 'react';
import {
  type WorkflowCanvasIssueInput,
  type WorkflowDrillStep,
  type WorkflowDrillTarget,
  WorkflowInspectorPortal,
} from '@/features/workflows/common';
import type { WorkflowAgentOption, WorkflowOption } from '../model/workflow-editor-types';
import type { WorkflowSaveAction } from './workflow-detail-helpers';
import { EdgeInspector } from './workflow-graph-panels';
import { WorkflowNodeInspector } from './workflow-node-inspector';
import { type WorkflowOverviewContainer, WorkflowOverviewPanel } from './workflow-overview-panel';

export interface WorkflowGraphSidePanelProps {
  spec: WorkflowSpec;
  selectedNode: WorkflowNode | null;
  selectedEdge: WorkflowEdge | null;
  drillTargets: readonly WorkflowDrillTarget[];
  containers?: readonly WorkflowOverviewContainer[];
  variables: readonly string[];
  agents: readonly WorkflowAgentOption[];
  workflowOptions: readonly WorkflowOption[];
  issues: readonly WorkflowCanvasIssueInput[];
  visibleIssues?: readonly WorkflowCanvasIssueInput[];
  orgId?: string;
  readOnly: boolean;
  saveAction: WorkflowSaveAction;
  versionLabel: string;
  graphLabel?: string;
  nodeCount?: number;
  edgeCount?: number;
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
  containers,
  variables,
  agents,
  workflowOptions,
  issues,
  visibleIssues,
  orgId,
  readOnly,
  saveAction,
  versionLabel,
  graphLabel,
  nodeCount,
  edgeCount,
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
  let content: ReactNode;
  if (inlineInspector !== undefined) {
    content = inlineInspector;
  } else if (selectedNode !== null) {
    content = (
      <WorkflowNodeInspector
        key={selectedNode.id}
        node={selectedNode}
        spec={spec}
        variables={variables}
        agents={agents}
        workflowOptions={workflowOptions}
        issues={nodeIssues}
        drillTargets={drillTargets}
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
        onDrill={onDrill}
        onClose={onClearSelection}
      />
    );
  } else if (selectedEdge !== null) {
    content = (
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
    );
  } else {
    content = (
      <WorkflowOverviewPanel
        spec={spec}
        issues={issues}
        saveAction={saveAction}
        archived={readOnly}
        versionLabel={versionLabel}
        {...(graphLabel === undefined ? {} : { graphLabel })}
        nodeCount={nodeCount ?? spec.graph.nodes.length}
        edgeCount={edgeCount ?? spec.graph.edges.length}
        {...(containers === undefined ? {} : { containers })}
        onSelectIssue={onSelectIssue}
        testId="workflow-graph-overview"
      />
    );
  }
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
