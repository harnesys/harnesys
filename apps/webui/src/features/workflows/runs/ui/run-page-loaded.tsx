import type { WorkflowRun } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { getWorkflowVersion, workflowVersionsQueryKey } from '@/shared/api/workflows';
import { cn } from '@/shared/lib/utils';
import { effectiveAmendmentForRun } from '../model/run-amendments';
import { errorStatusOf } from '../model/run-controls';
import type { WorkflowOpenNodeTarget } from '../model/run-routes';
import { RunPageWorkspace } from './run-page-workspace';
import { RunErrorState, RunForbiddenState, RunLoadingState } from './run-states';
import type { UseRunLiveResult } from './use-run-live';

export interface RunPageLoadedProps {
  orgId: string;
  workflowId?: string;
  className?: string;
  active?: boolean;
  inspectorActive?: boolean;
  onOpenWorkflow?: (workflowId?: string, node?: WorkflowOpenNodeTarget) => void;
  onOpenRun?: (workflowId: string, runId: string) => void;
  live: UseRunLiveResult;
  run: WorkflowRun;
}

function queryMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }
  return 'Request failed';
}

export function RunPageLoaded({
  orgId,
  workflowId,
  className,
  active = true,
  inspectorActive = true,
  onOpenWorkflow,
  onOpenRun,
  live,
  run,
}: RunPageLoadedProps) {
  const versionQuery = useQuery({
    queryKey: [...workflowVersionsQueryKey(orgId, run.definitionId), run.versionId],
    queryFn: () => getWorkflowVersion(orgId, run.definitionId, run.versionId),
    enabled: Boolean(orgId && run.definitionId && run.versionId),
  });
  const amendment = effectiveAmendmentForRun(run, live.state.amendments);
  const spec = amendment?.derivedSpec ?? versionQuery.data?.spec ?? null;
  if (spec === null) {
    const versionStatus = errorStatusOf(versionQuery.error);
    const shell = (child: React.ReactNode) => (
      <div
        className={cn('flex h-full min-h-0 min-w-0 flex-col bg-background', className)}
        data-testid="workflow-run-page"
        data-run-id={run.id}
        data-run-status={run.status}
      >
        {child}
      </div>
    );
    if (versionStatus === 403) {
      return shell(<RunForbiddenState message={queryMessage(versionQuery.error)} />);
    }
    if (versionStatus === 404) {
      return shell(
        <RunErrorState
          title="Workflow version not found"
          message="The version used by this run is no longer available."
        />,
      );
    }
    if (versionQuery.error !== null && versionQuery.error !== undefined) {
      return shell(
        <RunErrorState
          title="Could not load the workflow definition"
          message={queryMessage(versionQuery.error)}
          onRetry={() => void versionQuery.refetch()}
        />,
      );
    }
    return shell(<RunLoadingState label="Loading workflow definition…" />);
  }
  return (
    <RunPageWorkspace
      orgId={orgId}
      workflowId={workflowId}
      className={className}
      active={active}
      inspectorActive={inspectorActive}
      {...(onOpenWorkflow === undefined ? {} : { onOpenWorkflow })}
      {...(onOpenRun === undefined ? {} : { onOpenRun })}
      live={live}
      run={run}
      spec={spec}
    />
  );
}
