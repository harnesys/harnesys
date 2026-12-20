import { useNavigate } from 'react-router';
import { useIdeStore } from '@/features/ide';
import { WorkflowRunCard } from '@/features/workflows/runs';
import { studioPath } from '@/shared/config/routes';
import { cn } from '@/shared/lib/utils';

/**
 * Workflow run card rendered inside a chat thread.
 *
 * The shared thread-event contract (`@harnesys/studio-shared`) exposes
 * `kind: 'workflow'` with `source = workflowId`, `code = runId`,
 * `badge`/`title = workflow name`, `status` (run status at emit time) and
 * Workflow/Run fields. SR-RUN writes that event into the origin thread when a
 * workflow is launched from chat. `EventWakeCard` renders this component for
 * those events; the live run status, controls and human form come from
 * `WorkflowRunCard`'s per-run query/SSE subscription rather than from the
 * thread event itself.
 */
export interface WorkflowRunThreadCardProps {
  orgId: string;
  workflowId: string;
  runId: string;
  workflowName?: string;
  showControls?: boolean;
  showHumanForm?: boolean;
  className?: string;
  testId?: string;
}

export function WorkflowRunThreadCard({
  orgId,
  workflowId,
  runId,
  showControls = true,
  showHumanForm = true,
  className,
  testId = 'workflow-run-card',
}: WorkflowRunThreadCardProps) {
  const navigate = useNavigate();
  const openRun = () => {
    useIdeStore.getState().openWorkflow(orgId, workflowId, { runId });
    void navigate(studioPath.workflowRun(orgId, workflowId, runId));
  };
  return (
    <WorkflowRunCard
      orgId={orgId}
      runId={runId}
      onOpen={openRun}
      showControls={showControls}
      showHumanForm={showHumanForm}
      className={cn(className)}
      testId={testId}
    />
  );
}
