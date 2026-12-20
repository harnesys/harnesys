import { useNavigate } from 'react-router';
import { useIdeStore } from '@/features/ide';
import { WorkflowRunCard } from '@/features/workflows/runs';
import { studioPath } from '@/shared/config/routes';
import { cn } from '@/shared/lib/utils';

/**
 * Seam for the workflow run thread card.
 *
 * The shared thread-event contract has no workflow event kind yet. When FC adds
 * `kind: 'workflow'` to `ThreadEventKind`/`THREAD_EVENT_KINDS` in
 * `@harnesys/studio-shared` with `code = runId`, `source = workflowId`,
 * optional `badge = workflow name` and `status`, SR-RUN emits
 * `threadEventText({ kind: 'workflow', source: workflowId, code: runId, ... })`
 * into the origin thread. Render this component from
 * `widgets/chat-transcript/ui/event-wake-card.tsx` (or `user-segment.tsx` when
 * `view.kind === 'workflow'`) using those parsed fields.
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
