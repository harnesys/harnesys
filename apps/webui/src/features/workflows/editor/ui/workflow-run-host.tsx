import { useNavigate } from 'react-router';
import { WorkflowRunPage } from '@/features/workflows/runs';
import { studioPath } from '@/shared/config/routes';

/** Mounts UI-RUN's live run page at `/o/:orgId/workflows/:workflowId/runs/:runId`. */
export function WorkflowRunHost({
  orgId,
  workflowId,
  runId,
}: {
  orgId: string;
  workflowId: string;
  runId: string;
}) {
  const navigate = useNavigate();
  return (
    <WorkflowRunPage
      orgId={orgId}
      runId={runId}
      workflowId={workflowId}
      className="flex-1"
      onNavigateBack={() => {
        void navigate(studioPath.workflow(orgId, workflowId));
      }}
    />
  );
}
