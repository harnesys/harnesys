import type { WorkflowRun } from '@harnesys/contracts';
import { WORKFLOW_RUN_STATUSES, type WorkflowRunStatus } from '@harnesys/contracts';
import type { UseQueryResult } from '@tanstack/react-query';
import { useQuery } from '@tanstack/react-query';
import { SearchIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useIdeStore } from '@/features/ide';
import { filterWorkflowRuns, WorkflowRunsList } from '@/features/workflows/library';
import { listWorkflowRuns, workflowRunsQueryKey } from '@/shared/api/workflows';
import { studioPath } from '@/shared/config/routes';
import { Input } from '@/shared/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { Skeleton } from '@/shared/ui/skeleton';

export function WorkflowRunsTab({ orgId, workflowId }: { orgId: string; workflowId: string }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<WorkflowRunStatus | 'all'>('all');
  const runsQuery = useQuery({
    queryKey: [...workflowRunsQueryKey(orgId, { workflowId, limit: 100 }), 'tab'],
    queryFn: () => listWorkflowRuns(orgId, { workflowId, limit: 100 }),
    enabled: Boolean(orgId && workflowId),
  });
  const runs = filterWorkflowRuns(runsQuery.data ?? [], {
    query,
    status,
    workflowId,
  });
  const openRun = (runId: string) => {
    useIdeStore.getState().openWorkflow(orgId, workflowId, { runId });
    void navigate(studioPath.workflowRun(orgId, workflowId, runId));
  };
  return (
    <div
      className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3"
      data-testid="workflow-runs-tab"
    >
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-52 flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            placeholder="Search runs"
            aria-label="Search runs"
            className="h-8 pl-8"
            onChange={(event) => setQuery(event.target.value)}
            data-testid="workflow-runs-search"
          />
        </div>
        <Select
          items={[
            { value: 'all', label: 'All statuses' },
            ...WORKFLOW_RUN_STATUSES.map((entry) => ({
              value: entry,
              label: entry.replaceAll('_', ' '),
            })),
          ]}
          value={status}
          onValueChange={(next) => {
            if (typeof next === 'string') {
              setStatus(next as WorkflowRunStatus | 'all');
            }
          }}
        >
          <SelectTrigger
            className="w-44"
            aria-label="Filter runs by status"
            data-testid="workflow-runs-status"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="all">All statuses</SelectItem>
              {WORKFLOW_RUN_STATUSES.map((entry) => (
                <SelectItem key={entry} value={entry}>
                  {entry.replaceAll('_', ' ')}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
      <RunsTabContent query={runsQuery} runs={runs} onOpenRun={(runId) => openRun(runId)} />
    </div>
  );
}

function RunsTabContent({
  query,
  runs,
  onOpenRun,
}: {
  query: UseQueryResult<WorkflowRun[], Error>;
  runs: readonly WorkflowRun[];
  onOpenRun: (runId: string) => void;
}) {
  if (query.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
    );
  }
  if (query.isError) {
    return (
      <p className="text-destructive text-sm" data-testid="workflow-runs-tab-error">
        {query.error instanceof Error ? query.error.message : 'Could not load workflow runs'}
      </p>
    );
  }
  return (
    <WorkflowRunsList
      runs={runs}
      showWorkflowName={false}
      height={460}
      testId="workflow-runs-tab-list"
      emptyTitle="No runs for this workflow"
      emptyHint="Start a run from the Graph tab or from chat."
      onOpen={(run) => onOpenRun(run.id)}
    />
  );
}
