// SEAM: UI-RUN replaces this placeholder with WorkflowRunPage from
// `@/features/workflows/runs` after its branch merges (live graph, inspector, controls, human form).
import { useQuery } from '@tanstack/react-query';
import { ArrowLeftIcon, WorkflowIcon } from 'lucide-react';
import { useNavigate } from 'react-router';
import { WorkflowForeachProgress, WorkflowRunStatusBadge } from '@/features/workflows/common';
import { workflowRunQuery } from '@/shared/api/workflows';
import { studioPath } from '@/shared/config/routes';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Button } from '@/shared/ui/button';
import { PageHeader, PageHeaderIcon } from '@/shared/ui/page-header';
import { Spinner } from '@/shared/ui/spinner';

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
  const query = useQuery(workflowRunQuery(orgId, runId));
  const back = () => {
    void navigate(studioPath.workflow(orgId, workflowId));
  };
  if (query.isPending) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Spinner className="size-5 text-muted-foreground" />
      </div>
    );
  }
  if (query.isError) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6">
        <p className="text-destructive text-sm">
          {query.error instanceof Error ? query.error.message : 'Could not load workflow run'}
        </p>
        <Button variant="outline" size="sm" onClick={back}>
          Back to workflow
        </Button>
      </div>
    );
  }
  const { run, steps } = query.data;
  const done = steps.filter((step) => step.status === 'ok').length;
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="workflow-run-host">
      <PageHeader
        icon={
          <PageHeaderIcon>
            <WorkflowIcon className="size-4" />
          </PageHeaderIcon>
        }
        title={run.definitionName ?? 'Workflow run'}
        subtitle={`Run ${run.id.slice(0, 8)}… · v${run.versionNumber ?? '?'} · ${relativeTimeText(run.createdAt)}`}
        badge={<WorkflowRunStatusBadge status={run.status} />}
        actions={
          <Button variant="outline" size="sm" onClick={back} data-testid="workflow-run-back">
            <ArrowLeftIcon /> Workflow
          </Button>
        }
      />
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3">
        <div className="max-w-md">
          <WorkflowForeachProgress
            progress={{ done, total: steps.length }}
            testId="workflow-run-host-progress"
          />
        </div>
        <div className="rounded-lg border border-dashed bg-muted/20 px-4 py-6 text-center">
          <p className="font-medium text-sm">Live run viewer is being connected</p>
          <p className="mx-auto mt-1 max-w-md text-muted-foreground text-xs leading-relaxed">
            The live graph, step inspector, run controls and human task form are provided by the
            UI-RUN surface. This route already carries the canonical workflow/run ids so the run
            page can mount here without a shell change.
          </p>
          {run.error ? <p className="mt-2 text-destructive text-xs">{run.error.message}</p> : null}
        </div>
      </div>
    </div>
  );
}
