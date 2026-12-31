import { cn } from '@/shared/lib/utils';
import { errorStatusOf } from '../model/run-controls';
import type { WorkflowOpenNodeTarget } from '../model/run-routes';
import { RunPageLoaded } from './run-page-loaded';
import { RunErrorState, RunForbiddenState, RunLoadingState, RunNotFoundState } from './run-states';
import { useRunLive } from './use-run-live';

export interface WorkflowRunPageProps {
  orgId: string;
  runId: string;
  workflowId?: string;
  className?: string;
  active?: boolean;
  inspectorActive?: boolean;
  onOpenWorkflow?: (workflowId?: string, node?: WorkflowOpenNodeTarget) => void;
  onOpenRun?: (workflowId: string, runId: string) => void;
}

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }
  return 'Request failed';
}

export function WorkflowRunPage({
  orgId,
  runId,
  workflowId,
  className,
  active = true,
  inspectorActive = true,
  onOpenWorkflow,
  onOpenRun,
}: WorkflowRunPageProps) {
  const live = useRunLive({ orgId, runId });
  const run = live.state.run;
  const queryErrorStatus = errorStatusOf(live.queryError);
  const shell = (child: React.ReactNode) => (
    <div
      className={cn('flex h-full min-h-0 min-w-0 flex-col bg-background', className)}
      data-testid="workflow-run-page"
    >
      {child}
    </div>
  );
  if (queryErrorStatus === 403 || live.connection === 'forbidden') {
    const message =
      live.queryError === null || live.queryError === undefined
        ? undefined
        : messageOf(live.queryError);
    return shell(<RunForbiddenState message={message} />);
  }
  if (queryErrorStatus === 404 || live.connection === 'not_found') {
    return shell(<RunNotFoundState />);
  }
  if (run === null) {
    if (live.queryError !== null && live.queryError !== undefined) {
      return shell(
        <RunErrorState message={messageOf(live.queryError)} onRetry={() => void live.refetch()} />,
      );
    }
    if (live.streamError !== null && live.connection === 'error') {
      return shell(
        <RunErrorState message={live.streamError} onRetry={() => void live.refetch()} />,
      );
    }
    return shell(<RunLoadingState />);
  }
  return (
    <RunPageLoaded
      orgId={orgId}
      workflowId={workflowId}
      className={className}
      active={active}
      inspectorActive={inspectorActive}
      {...(onOpenWorkflow === undefined ? {} : { onOpenWorkflow })}
      {...(onOpenRun === undefined ? {} : { onOpenRun })}
      live={live}
      run={run}
    />
  );
}
