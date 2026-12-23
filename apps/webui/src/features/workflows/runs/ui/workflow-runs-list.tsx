import {
  WORKFLOW_RUN_ORIGINS,
  WORKFLOW_RUN_STATUSES,
  type WorkflowRun,
  type WorkflowRunOrigin,
} from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCwIcon, SearchIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { VirtualList, WorkflowRunStatusBadge } from '@/features/workflows/common';
import { applyWorkflowRunsWatchFrame } from '@/features/workflows/library/model/workflow-watch';
import { watchWorkflowRuns, workflowRunsQuery } from '@/shared/api/workflows';
import { formatDayTime } from '@/shared/lib/format-clock';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Spinner } from '@/shared/ui/spinner';
import { Switch } from '@/shared/ui/switch';
import { errorStatusOf } from '../model/run-controls';
import { formatRunDurationBetween, formatUsageCostLine, shortId } from '../model/run-format';
import {
  buildWorkflowRunsListView,
  type RunListOriginFilter,
  type RunListSort,
  type RunListStatusFilter,
} from '../model/run-list';
import { RunEmptyState, RunErrorState, RunForbiddenState } from './run-states';

export interface WorkflowRunsListProps {
  orgId: string;
  workflowId?: string;
  activeRunId?: string;
  onSelect?: (run: WorkflowRun) => void;
  onOpen?: (run: WorkflowRun) => void;
  height?: number;
  className?: string;
  testId?: string;
  includeArchived?: boolean;
  onToggleArchived?: () => void;
}

const ROW_HEIGHT = 84;

function runSubtitle(run: WorkflowRun, timeZone: string): string {
  const parts: string[] = [];
  if (run.versionNumber !== undefined) {
    parts.push(`v${run.versionNumber}`);
  }
  parts.push(run.origin);
  parts.push(formatDayTime(run.createdAt, timeZone));
  parts.push(formatRunDurationBetween(run.startedAt, run.settledAt, Date.now()));
  return parts.join(' · ');
}

export function WorkflowRunsList({
  orgId,
  workflowId,
  activeRunId,
  onSelect,
  onOpen,
  height,
  className,
  testId = 'workflow-runs-list',
  includeArchived = false,
  onToggleArchived,
}: WorkflowRunsListProps) {
  const queryClient = useQueryClient();
  const timeZone = useOrgTimeZone();
  const filter =
    workflowId === undefined
      ? { limit: 50, ...(includeArchived ? { includeArchived: true } : {}) }
      : { workflowId, limit: 50, ...(includeArchived ? { includeArchived: true } : {}) };
  const query = useQuery({
    ...workflowRunsQuery(orgId, filter),
    enabled: Boolean(orgId),
  });
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<RunListStatusFilter>('all');
  const [origin, setOrigin] = useState<RunListOriginFilter>('all');
  const [sort, setSort] = useState<RunListSort>('newest');

  useEffect(() => {
    if (!orgId) {
      return;
    }
    return watchWorkflowRuns(orgId, (frame) => {
      if (workflowId !== undefined && frame.workflowId !== workflowId) {
        return;
      }
      applyWorkflowRunsWatchFrame(queryClient, orgId, frame);
    });
  }, [orgId, workflowId, queryClient]);

  if (errorStatusOf(query.error) === 403) {
    return (
      <div className={cn('flex min-h-0 flex-1 flex-col', className)} data-testid={testId}>
        <RunForbiddenState message="You do not have permission to list workflow runs." />
      </div>
    );
  }
  if (query.error !== null && query.error !== undefined) {
    return (
      <div className={cn('flex min-h-0 flex-1 flex-col', className)} data-testid={testId}>
        <RunErrorState
          title="Could not load runs"
          message={query.error instanceof Error ? query.error.message : 'Request failed'}
          testId="workflow-runs-error"
          onRetry={() => void query.refetch()}
        />
      </div>
    );
  }
  const runs = query.data ?? [];
  const view = buildWorkflowRunsListView(runs, { query: search, status, origin, sort });
  const selectRow = (run: WorkflowRun): void => {
    if (onSelect !== undefined) {
      onSelect(run);
      return;
    }
    onOpen?.(run);
  };
  return (
    <div className={cn('flex min-h-0 min-w-0 flex-1 flex-col', className)} data-testid={testId}>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-border border-b p-2.5">
        <div className="relative min-w-40 flex-1">
          <SearchIcon
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            value={search}
            placeholder="Search runs…"
            aria-label="Search workflow runs"
            className="h-7 pl-7 text-xs"
            data-testid="workflow-runs-search"
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <Select value={status} onValueChange={(value) => setStatus(value as RunListStatusFilter)}>
          <SelectTrigger
            size="sm"
            className="w-32 text-xs"
            data-testid="workflow-runs-status-filter"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            {WORKFLOW_RUN_STATUSES.map((value) => (
              <SelectItem key={value} value={value}>
                {value}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={origin} onValueChange={(value) => setOrigin(value as RunListOriginFilter)}>
          <SelectTrigger
            size="sm"
            className="w-32 text-xs"
            data-testid="workflow-runs-origin-filter"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All origins</SelectItem>
            {WORKFLOW_RUN_ORIGINS.map((value) => (
              <SelectItem key={value} value={value as WorkflowRunOrigin}>
                {value}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={sort} onValueChange={(value) => setSort(value as RunListSort)}>
          <SelectTrigger size="sm" className="w-28 text-xs" data-testid="workflow-runs-sort">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="newest">Newest</SelectItem>
            <SelectItem value="oldest">Oldest</SelectItem>
          </SelectContent>
        </Select>
        {onToggleArchived !== undefined ? (
          <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground text-xs">
            <Switch
              size="sm"
              aria-label="Show archived runs"
              checked={includeArchived}
              onCheckedChange={onToggleArchived}
              data-testid="workflow-runs-show-archived"
            />
            Show archived
          </span>
        ) : null}
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label="Reload runs"
          title="Reload runs"
          disabled={query.isFetching}
          data-testid="workflow-runs-reload"
          onClick={() => void query.refetch()}
        >
          <RefreshCwIcon
            aria-hidden="true"
            className={query.isFetching ? 'animate-spin' : undefined}
          />
        </Button>
        <span className="flex w-full items-center gap-2 text-[11px] text-muted-foreground">
          <span>
            {view.visible.length} of {view.all.length} runs
          </span>
          {view.activeCount > 0 ? (
            <span className="text-live">{view.activeCount} active</span>
          ) : null}
        </span>
      </div>
      {query.isPending ? (
        <div
          className="flex flex-1 items-center justify-center gap-2 p-6 text-muted-foreground text-xs"
          data-testid="workflow-runs-loading"
        >
          <Spinner className="size-4" />
          Loading runs…
        </div>
      ) : (
        <VirtualList
          items={view.visible}
          itemHeight={ROW_HEIGHT}
          height={height}
          ariaLabel="Workflow runs"
          className="min-h-0 flex-1"
          itemClassName="border-border/50 border-b"
          testId="workflow-runs-virtual-list"
          getKey={(run) => run.id}
          onSelect={(run) => {
            if (onSelect !== undefined || onOpen !== undefined) {
              selectRow(run);
            }
          }}
          emptyState={
            <RunEmptyState
              title={runs.length === 0 ? 'No runs yet' : 'No runs match these filters'}
              description={
                runs.length === 0
                  ? 'Start the workflow to see its live progress here.'
                  : 'Clear the search or filters to see more runs.'
              }
              testId="workflow-runs-empty"
            />
          }
          renderItem={(run) => {
            const active = run.id === activeRunId;
            const clickable = onSelect !== undefined || onOpen !== undefined;
            return (
              <button
                type="button"
                className={cn(
                  'flex h-full w-full min-w-0 flex-col justify-center gap-1 px-3 text-left outline-none hover:bg-accent/50 focus-visible:bg-accent',
                  active && 'bg-accent/40',
                )}
                disabled={!clickable}
                data-testid={`workflow-run-row-${run.id}`}
                data-run-id={run.id}
                data-run-status={run.status}
                onClick={() => selectRow(run)}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-medium text-sm">
                    {run.definitionName ?? `Workflow ${shortId(run.definitionId)}`}
                  </span>
                  <WorkflowRunStatusBadge status={run.status} />
                </div>
                <div className="flex min-w-0 items-center gap-2 text-[11px] text-muted-foreground">
                  <span className="truncate">{runSubtitle(run, timeZone)}</span>
                  <span className="ml-auto shrink-0 font-mono tabular-nums">
                    {formatUsageCostLine(run)}
                  </span>
                </div>
                {run.error === null || run.error === undefined ? (
                  <span className="truncate font-mono text-[10px] text-muted-foreground">
                    {run.id}
                  </span>
                ) : (
                  <span className="truncate text-destructive text-xs" title={run.error.message}>
                    {run.error.code}: {run.error.message}
                  </span>
                )}
              </button>
            );
          }}
        />
      )}
    </div>
  );
}
