import { useNavigate } from 'react-router';
import { WorkflowRunPage } from '@/features/workflows/runs';
import { studioPath } from '@/shared/config/routes';

/** Mounts UI-RUN's live run page at `/o/:orgId/workflows/:workflowId/runs/:runId`. */
export function WorkflowRunHost({
  orgId,
  workflowId,
  runId,
  active = true,
  inspectorActive = true,
}: {
  orgId: string;
  workflowId: string;
  runId: string;
  active?: boolean;
  inspectorActive?: boolean;
}) {
  const navigate = useNavigate();
  return (
    <WorkflowRunPage
      orgId={orgId}
      runId={runId}
      workflowId={workflowId}
      className="flex-1"
      active={active}
      inspectorActive={inspectorActive}
      onOpenWorkflow={(targetWorkflowId, targetNode) => {
        const base = studioPath.workflow(orgId, targetWorkflowId ?? workflowId);
        if (targetNode === undefined) {
          void navigate(base);
          return;
        }
        const params = new URLSearchParams({ node: targetNode.nodeId });
        if (targetNode.drillPath.length > 0) {
          params.set('drill', JSON.stringify(targetNode.drillPath));
        }
        void navigate(`${base}?${params.toString()}`);
      }}
      onOpenRun={(targetWorkflowId, runId) => {
        void navigate(studioPath.workflowRun(orgId, targetWorkflowId, runId));
      }}
    />
  );
}
