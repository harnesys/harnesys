import type { WorkflowRun } from '@harnesys/contracts';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { VirtualList, WorkflowRunStatusBadge } from '@/features/workflows/common';
import { formatDayTime } from '@/shared/lib/format-clock';
import { cn } from '@/shared/lib/utils';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/shared/ui/empty';
import { workflowRunLabel, workflowRunMeta } from '../model/workflow-library';

export interface WorkflowRunsCompactListProps {
  runs: readonly WorkflowRun[];
  onOpen: (run: WorkflowRun) => void;
  showWorkflowName?: boolean;
  height?: number;
  emptyTitle?: string;
  emptyHint?: string;
  testId?: string;
  className?: string;
}

export function WorkflowRunsCompactList({
  runs,
  onOpen,
  showWorkflowName = true,
  height = 420,
  emptyTitle = 'No workflow runs yet',
  emptyHint = 'Start a run from a workflow page or the composer.',
  testId = 'workflow-runs-list',
  className,
}: WorkflowRunsCompactListProps) {
  const timeZone = useOrgTimeZone();
  return (
    <VirtualList
      items={runs}
      itemHeight={56}
      height={height}
      ariaLabel="Workflow runs"
      getKey={(run) => run.id}
      onSelect={(run) => onOpen(run)}
      testId={testId}
      className={cn('rounded-lg border bg-card', className)}
      itemClassName="cursor-pointer border-border/50 border-b last:border-b-0 hover:bg-muted/40"
      emptyState={
        <Empty className="border border-dashed">
          <EmptyHeader>
            <EmptyTitle>{emptyTitle}</EmptyTitle>
            <EmptyDescription>{emptyHint}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      }
      renderItem={(run) => (
        <div
          className="flex h-full min-w-0 items-center gap-3 px-3 py-1.5"
          data-testid={`workflow-run-row-${run.id}`}
        >
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate font-medium text-sm leading-5">
              {showWorkflowName ? workflowRunLabel(run) : workflowRunMeta(run)}
            </span>
            <span className="truncate font-mono text-[11px] text-muted-foreground">
              {showWorkflowName ? `${workflowRunMeta(run)} · ${run.id.slice(0, 8)}…` : run.id}
            </span>
            {run.error?.message ? (
              <span className="truncate text-[11px] text-destructive">{run.error.message}</span>
            ) : null}
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <WorkflowRunStatusBadge status={run.status} />
            <span className="text-[10px] text-muted-foreground tabular-nums">
              {formatDayTime(run.createdAt, timeZone)}
            </span>
          </div>
        </div>
      )}
    />
  );
}
