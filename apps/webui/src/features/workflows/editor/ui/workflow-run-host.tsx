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
      onOpenWorkflow={(targetWorkflowId) => {
        void navigate(studioPath.workflow(orgId, targetWorkflowId ?? workflowId));
      }}
      onOpenRun={(targetWorkflowId, runId) => {
        void navigate(studioPath.workflowRun(orgId, targetWorkflowId, runId));
      }}
    />
  );
}
