import { useLocation, useNavigate } from 'react-router';
import { WorkflowRunPage } from '@/features/workflows/runs';
import { workflowRunBackPath } from '@/features/workflows/runs/model/run-routes';
import { studioPath } from '@/shared/config/routes';

interface WorkflowRunLocationState {
  from?: unknown;
}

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
  const location = useLocation();
  const state = location.state as WorkflowRunLocationState | null;
  const from = typeof state?.from === 'string' ? state.from : null;
  const fromLibrary = from === 'library-runs';
  const backPath = workflowRunBackPath(orgId, workflowId, from);
  return (
    <WorkflowRunPage
      orgId={orgId}
      runId={runId}
      workflowId={workflowId}
      className="flex-1"
      active={active}
      inspectorActive={inspectorActive}
      backLabel={fromLibrary ? 'Back to library runs' : 'Back to workflow runs'}
      onNavigateBack={() => {
        void navigate(backPath);
      }}
      onOpenWorkflow={() => {
        void navigate(studioPath.workflow(orgId, workflowId));
      }}
    />
  );
}
