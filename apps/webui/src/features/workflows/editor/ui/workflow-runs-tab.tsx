import type { WorkflowRun } from '@harnesys/contracts';
import { useNavigate } from 'react-router';
import { useIdeStore } from '@/features/ide';
import { WorkflowRunsList } from '@/features/workflows/runs';
import { studioPath } from '@/shared/config/routes';

export function WorkflowRunsTab({ orgId, workflowId }: { orgId: string; workflowId: string }) {
  const navigate = useNavigate();
  const openRun = (run: WorkflowRun) => {
    useIdeStore.getState().openWorkflow(orgId, workflowId, { runId: run.id });
    void navigate(studioPath.workflowRun(orgId, workflowId, run.id), {
      state: { from: 'workflow-runs' },
    });
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col p-3" data-testid="workflow-runs-tab">
      <WorkflowRunsList
        orgId={orgId}
        workflowId={workflowId}
        className="min-h-0 flex-1"
        testId="workflow-runs-tab-list"
        onOpen={openRun}
      />
    </div>
  );
}
