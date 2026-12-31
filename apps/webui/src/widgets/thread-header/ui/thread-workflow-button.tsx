import { WorkflowIcon } from 'lucide-react';
import { useNavigate } from 'react-router';
import type { Thread } from '@/entities/thread';
import { useIdeStore } from '@/features/ide';
import { getWorkflowRun } from '@/shared/api/workflows';
import { studioPath } from '@/shared/config/routes';
import { Button } from '@/shared/ui/button';
import { toast } from '@/shared/ui/toast';

export function ThreadWorkflowButton({ thread, orgId }: { thread: Thread; orgId: string }) {
  const navigate = useNavigate();
  const runId = thread.kind === 'workflow' ? thread.workflowRunId : undefined;
  if (!runId) {
    return null;
  }
  const openWorkflow = () => {
    const workflowOrgId = thread.orgId ?? orgId;
    void getWorkflowRun(workflowOrgId, runId)
      .then(({ run }) => {
        useIdeStore.getState().openWorkflow(workflowOrgId, run.definitionId, { runId: run.id });
        void navigate(studioPath.workflowRun(workflowOrgId, run.definitionId, run.id));
      })
      .catch((error: unknown) => {
        toast.add({
          title: 'Could not open workflow',
          description: error instanceof Error ? error.message : 'Request failed',
        });
      });
  };
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      title="Open workflow"
      aria-label="Open workflow"
      data-testid="thread-open-workflow"
      className="text-muted-foreground"
      onClick={openWorkflow}
    >
      <WorkflowIcon />
    </Button>
  );
}
