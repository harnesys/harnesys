import type { WorkflowDefinition, WorkflowSpec } from '@harnesys/contracts';
import type { WorkflowCanvasIssueInput } from '@/features/workflows/common';
import { WorkflowInspectorPortal } from '@/features/workflows/common';
import { WorkflowOverviewPanel } from './workflow-overview-panel';

export interface WorkflowContextSidePanelProps {
  definition: WorkflowDefinition;
  spec: WorkflowSpec;
  issues: readonly WorkflowCanvasIssueInput[];
  active: boolean;
  onSelectIssue: (issue: WorkflowCanvasIssueInput) => void;
  onOpenGraph: () => void;
}

export function WorkflowContextSidePanel({
  definition,
  spec,
  issues,
  active,
  onSelectIssue,
  onOpenGraph,
}: WorkflowContextSidePanelProps) {
  return (
    <WorkflowInspectorPortal active={active}>
      <WorkflowOverviewPanel
        definition={definition}
        spec={spec}
        issues={issues}
        onSelectIssue={onSelectIssue}
        context="workflow"
        onOpenGraph={onOpenGraph}
        testId="workflow-context-overview"
      />
    </WorkflowInspectorPortal>
  );
}
