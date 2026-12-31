import type { WorkflowDefinition, WorkflowSpec } from '@harnesys/contracts';
import type { WorkflowCanvasIssueInput } from '@/features/workflows/common';
import { WorkflowInspectorPortal } from '@/features/workflows/common';
import { workflowVersionLabel } from '@/features/workflows/library';
import type { WorkflowSaveAction } from './workflow-detail-helpers';
import { WorkflowOverviewPanel } from './workflow-overview-panel';

export interface WorkflowContextSidePanelProps {
  definition: WorkflowDefinition;
  spec: WorkflowSpec;
  issues: readonly WorkflowCanvasIssueInput[];
  saveAction: WorkflowSaveAction;
  archived: boolean;
  onSelectIssue: (issue: WorkflowCanvasIssueInput) => void;
  onOpenGraph: () => void;
}

export function WorkflowContextSidePanel({
  definition,
  spec,
  issues,
  saveAction,
  archived,
  onSelectIssue,
  onOpenGraph,
}: WorkflowContextSidePanelProps) {
  return (
    <WorkflowInspectorPortal>
      <WorkflowOverviewPanel
        spec={spec}
        issues={issues}
        saveAction={saveAction}
        archived={archived}
        versionLabel={workflowVersionLabel(definition)}
        nodeCount={spec.graph.nodes.length}
        edgeCount={spec.graph.edges.length}
        onSelectIssue={onSelectIssue}
        context="workflow"
        onOpenGraph={onOpenGraph}
        testId="workflow-context-overview"
      />
    </WorkflowInspectorPortal>
  );
}
