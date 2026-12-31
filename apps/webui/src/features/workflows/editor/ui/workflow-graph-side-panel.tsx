import type {
  WorkflowDefinition,
  WorkflowEdge,
  WorkflowNode,
  WorkflowSpec,
} from '@harnesys/contracts';
import type { ReactNode } from 'react';
import {
  type WorkflowCanvasIssueInput,
  WorkflowInspectorPortal,
} from '@/features/workflows/common';
import type { WorkflowAgentOption, WorkflowOption } from '../model/workflow-editor-types';
import { EdgeInspector } from './workflow-graph-panels';
import { WorkflowNodeInspector } from './workflow-node-inspector';
import { WorkflowOverviewPanel } from './workflow-overview-panel';

export interface WorkflowGraphSidePanelProps {
  definition: WorkflowDefinition;
  spec: WorkflowSpec;
  selectedNode: WorkflowNode | null;
  selectedEdge: WorkflowEdge | null;
  variables: readonly string[];
  agents: readonly WorkflowAgentOption[];
  workflowOptions: readonly WorkflowOption[];
  issues: readonly WorkflowCanvasIssueInput[];
  visibleIssues?: readonly WorkflowCanvasIssueInput[];
  orgId?: string;
  readOnly: boolean;
  active: boolean;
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
  definition,
  spec,
  selectedNode,
  selectedEdge,
  variables,
  agents,
  workflowOptions,
  issues,
  visibleIssues,
  orgId,
  readOnly,
  active,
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
        definition={definition}
        spec={spec}
        issues={issues}
        onSelectIssue={onSelectIssue}
        testId="workflow-graph-overview"
      />
    );
  }
  return (
    <WorkflowInspectorPortal active={active}>
      <div
        className="flex min-h-0 min-w-0 flex-1 flex-col bg-background"
        data-testid="workflow-graph-side-panel"
      >
        {content}
      </div>
    </WorkflowInspectorPortal>
  );
}
