import type { WorkflowHumanTask, WorkflowRun } from '@harnesys/contracts';
import { isTerminalWorkflowRunStatus } from '@harnesys/contracts';
import { ArrowUpRightIcon, MessageSquareIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { WorkflowRunStatusBadge } from '@/features/workflows/common';
import { workflowRunOriginLabel } from '@/features/workflows/library/model/workflow-library';
import { formatDayTime } from '@/shared/lib/format-clock';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Progress } from '@/shared/ui/progress';
import { Skeleton } from '@/shared/ui/skeleton';
import { Spinner } from '@/shared/ui/spinner';
import { errorStatusOf } from '../model/run-controls';
import {
  formatRunDurationBetween,
  formatUsageCostLine,
  summarizeRunSteps,
} from '../model/run-format';
import { pendingHumanTasks } from '../model/run-human';
import { RunControls } from './run-controls';
import { useRunActions } from './use-run-actions';
import { type RunStreamConnection, type UseRunLiveResult, useRunLive } from './use-run-live';
import { useRunNow } from './use-run-now';
import { WorkflowHumanForm } from './workflow-human-form';

export interface WorkflowRunCardProps {
  orgId: string;
  runId?: string;
  run?: WorkflowRun;
  onOpen?: () => void;
  href?: string;
  showControls?: boolean;
  showHumanForm?: boolean;
  onResponded?: (task: WorkflowHumanTask) => void;
  className?: string;
  testId?: string;
}

function OpenAction({
  onOpen,
  href,
  label = 'Open run',
  children,
}: {
  onOpen?: () => void;
  href?: string;
  label?: string;
  children?: ReactNode;
}) {
  if (onOpen !== undefined) {
    return (
      <Button
        type="button"
        size="xs"
        variant="outline"
        data-testid="workflow-run-card-open"
        onClick={onOpen}
      >
        {children}
        {label}
      </Button>
    );
  }
  if (href !== undefined) {
    return (
      <a
        className="inline-flex h-6 items-center gap-1 rounded-lg border px-2 text-xs hover:bg-accent"
        href={href}
        data-testid="workflow-run-card-open"
      >
        {children}
        {label}
        <ArrowUpRightIcon aria-hidden="true" className="size-3" />
      </a>
    );
  }
  return null;
}

function CardFallback({
  status,
  connection,
  live,
  testId,
  className,
}: {
  status: number | null;
  connection: RunStreamConnection;
  live: UseRunLiveResult;
  testId: string;
  className: string | undefined;
}) {
  if (status === 403 || connection === 'forbidden') {
    return (
      <Card size="sm" className={cn('gap-2 p-3', className)} data-testid={testId}>
        <ErrorNotice title="Not allowed" message="You cannot view this workflow run." />
      </Card>
    );
  }
  if (status === 404 || connection === 'not_found') {
    return (
      <Card size="sm" className={cn('gap-2 p-3', className)} data-testid={testId}>
        <p className="text-muted-foreground text-xs">Workflow run not found.</p>
      </Card>
    );
  }
  if (live.queryError !== null && live.queryError !== undefined) {
    return (
      <Card size="sm" className={cn('gap-2 p-3', className)} data-testid={testId}>
        <ErrorNotice
          title="Could not load run"
          message={live.queryError instanceof Error ? live.queryError.message : 'Request failed'}
        />
      </Card>
    );
  }
  return (
    <Card size="sm" className={cn('gap-2 p-3', className)} data-testid={testId}>
      <div className="flex items-center gap-2 text-muted-foreground text-xs">
        <Spinner className="size-3.5" />
        Loading workflow run…
      </div>
      <Skeleton className="h-3 w-2/3" />
      <Skeleton className="h-1.5 w-full" />
    </Card>
  );
}

interface RunCardContentProps {
  orgId: string;
  run: WorkflowRun;
  live: UseRunLiveResult;
  actions: ReturnType<typeof useRunActions>;
  now: number;
  onOpen?: () => void;
  href?: string;
  showControls: boolean;
  showHumanForm: boolean;
  onResponded?: (task: WorkflowHumanTask) => void;
  className?: string;
  testId: string;
}

function RunCardContent(props: RunCardContentProps) {
  const {
    orgId,
    run,
    live,
    actions,
    now,
    onOpen,
    href,
    showControls,
    showHumanForm,
    onResponded,
    className,
    testId,
  } = props;
  const timeZone = useOrgTimeZone();
  const pending = pendingHumanTasks(live.state.humanTasks);
  const summary = summarizeRunSteps(live.state.steps);
  const duration = formatRunDurationBetween(run.startedAt, run.settledAt, now);
  const firstPending = pending[0];
  return (
    <Card
      size="sm"
      className={cn('gap-2.5 p-3', className)}
      data-testid={testId}
      data-run-id={run.id}
      data-run-status={run.status}
    >
      <div className="flex min-w-0 items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="truncate font-medium text-sm" data-testid="workflow-run-card-title">
              {run.definitionName ?? 'Workflow run'}
            </span>
            <span data-testid="workflow-run-card-status" data-status={run.status}>
              <WorkflowRunStatusBadge status={run.status} />
            </span>
            {pending.length === 0 ? null : (
              <Badge
                variant="outline"
                className="gap-1 font-normal text-amber-700 dark:text-amber-400"
              >
                <MessageSquareIcon aria-hidden="true" className="size-3" />
                Input needed
              </Badge>
            )}
          </div>
          <span className="truncate font-mono text-[10px] text-muted-foreground">
            {run.id.slice(0, 8)}… · {workflowRunOriginLabel(run.origin)} ·{' '}
            {formatDayTime(run.createdAt, timeZone)} · {duration}
          </span>
        </div>
        <OpenAction onOpen={onOpen} href={href} />
      </div>
      {summary.total > 0 ? (
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span className="tabular-nums">
              {summary.done}/{summary.total} steps
            </span>
            <span className="flex items-center gap-2">
              {summary.running > 0 ? (
                <span className="text-live">{summary.running} running</span>
              ) : null}
              {summary.failed > 0 ? (
                <span className="text-destructive">{summary.failed} failed</span>
              ) : null}
              <span className="font-mono tabular-nums">{summary.percent}%</span>
            </span>
          </div>
          <Progress value={summary.percent} aria-label={`Run progress ${summary.percent}%`} />
        </div>
      ) : (
        <p className="text-[11px] text-muted-foreground">
          {run.status === 'queued' ? 'Waiting to start…' : 'No steps recorded yet.'}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span className="font-mono tabular-nums">{formatUsageCostLine(run)}</span>
        {run.error === null || run.error === undefined ? null : (
          <span className="truncate text-destructive" title={run.error.message}>
            {run.error.code}
          </span>
        )}
      </div>
      {showHumanForm && firstPending !== undefined ? (
        <WorkflowHumanForm
          orgId={orgId}
          task={firstPending}
          compact
          onResponded={onResponded}
          testId={`workflow-run-card-human-${firstPending.id}`}
        />
      ) : null}
      {showControls ? (
        <RunControls run={run} actions={actions} compact testIdPrefix="workflow-run-card-control" />
      ) : null}
    </Card>
  );
}

export function WorkflowRunCard({
  orgId,
  runId,
  run: providedRun,
  onOpen,
  href,
  showControls = true,
  showHumanForm = false,
  onResponded,
  className,
  testId = 'workflow-run-card',
}: WorkflowRunCardProps) {
  const resolvedRunId = runId ?? providedRun?.id ?? '';
  const live = useRunLive({ orgId, runId: resolvedRunId, seedRun: providedRun });
  const run = live.state.run ?? providedRun ?? null;
  const actions = useRunActions({
    orgId,
    runId: resolvedRunId,
    workflowId: run?.definitionId ?? '',
  });
  const active = run !== null && !isTerminalWorkflowRunStatus(run.status);
  const now = useRunNow(active);
  const errorStatus = errorStatusOf(live.queryError);
  if (
    run === null ||
    errorStatus === 403 ||
    errorStatus === 404 ||
    live.connection === 'forbidden' ||
    live.connection === 'not_found'
  ) {
    return (
      <CardFallback
        status={errorStatus}
        connection={live.connection}
        live={live}
        testId={testId}
        className={className}
      />
    );
  }
  return (
    <RunCardContent
      orgId={orgId}
      run={run}
      live={live}
      actions={actions}
      now={now}
      onOpen={onOpen}
      href={href}
      showControls={showControls}
      showHumanForm={showHumanForm}
      onResponded={onResponded}
      className={className}
      testId={testId}
    />
  );
}
