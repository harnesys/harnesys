import type { WorkflowRunStatus, WorkflowStepStatus } from '@harnesys/contracts';
import { LockIcon } from 'lucide-react';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { Progress } from '@/shared/ui/progress';
import { StatusDot } from '@/shared/ui/status-dot';
import type { WorkflowForeachProgressView, WorkflowNodeOverlay } from '../model/graph-types';
import {
  formatWorkflowDuration,
  workflowRunStatusVisual,
  workflowStepStatusVisual,
} from '../model/step-status';

export interface WorkflowStepStatusBadgeProps {
  status: WorkflowStepStatus;
  className?: string;
  testId?: string;
}

export function WorkflowStepStatusBadge({
  status,
  className,
  testId,
}: WorkflowStepStatusBadgeProps) {
  const visual = workflowStepStatusVisual(status);
  return (
    <Badge
      variant="outline"
      className={cn('gap-1.5 font-normal', className)}
      data-status={status}
      data-testid={testId ?? `workflow-step-status-${status}`}
    >
      <StatusDot tone={visual.tone} label={visual.label} />
      {visual.label}
    </Badge>
  );
}

export interface WorkflowRunStatusBadgeProps {
  status: WorkflowRunStatus;
  className?: string;
  testId?: string;
}

export function WorkflowRunStatusBadge({ status, className, testId }: WorkflowRunStatusBadgeProps) {
  const visual = workflowRunStatusVisual(status);
  return (
    <Badge
      variant="outline"
      className={cn('gap-1.5 font-normal', className)}
      data-run-status={status}
      data-testid={testId ?? `workflow-run-status-${status}`}
    >
      <StatusDot tone={visual.tone} label={visual.label} />
      {visual.label}
    </Badge>
  );
}

export interface WorkflowForeachProgressProps {
  progress: WorkflowForeachProgressView;
  className?: string;
  testId?: string;
}

export function WorkflowForeachProgress({
  progress,
  className,
  testId,
}: WorkflowForeachProgressProps) {
  const total = Math.max(0, progress.total);
  const done = Math.max(0, Math.min(progress.done, total));
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);
  return (
    <div className={cn('flex min-w-0 flex-col gap-1', className)} data-testid={testId}>
      <div className="flex min-w-0 items-center justify-between gap-2 text-[10px] leading-3">
        <span className="text-muted-foreground tabular-nums">
          {done}/{total}
        </span>
        {progress.failed !== undefined && progress.failed > 0 ? (
          <span className="text-destructive tabular-nums">{progress.failed} failed</span>
        ) : null}
        {progress.running !== undefined && progress.running > 0 ? (
          <span className="text-[color:var(--live)] tabular-nums">{progress.running} running</span>
        ) : null}
      </div>
      <Progress value={percent} aria-label={`Foreach progress ${done} of ${total}`} />
    </div>
  );
}

export interface WorkflowStatusOverlayProps {
  overlay?: WorkflowNodeOverlay;
  className?: string;
  testId?: string;
  showStatus?: boolean;
  showMetadata?: boolean;
}

export function WorkflowStatusOverlay({
  overlay,
  className,
  testId,
  showStatus = true,
  showMetadata = true,
}: WorkflowStatusOverlayProps) {
  if (overlay === undefined) {
    return null;
  }
  const showDuration = overlay.durationMs !== undefined && overlay.durationMs !== null;
  const hasMetadata =
    (overlay.attempt !== undefined && overlay.attempt > 0) ||
    showDuration ||
    overlay.locked === true;
  const showRow = (showStatus && overlay.status !== undefined) || (showMetadata && hasMetadata);
  const hasDetails =
    overlay.progress !== undefined ||
    overlay.errorMessage !== undefined ||
    overlay.lockedReason !== undefined;
  if (!showRow && !hasDetails) {
    return null;
  }
  return (
    <div
      className={cn('flex min-w-0 flex-col gap-1.5', className)}
      data-testid={testId ?? 'workflow-status-overlay'}
    >
      {showRow ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {showStatus && overlay.status !== undefined ? (
            <WorkflowStepStatusBadge status={overlay.status} />
          ) : null}
          {showMetadata && overlay.attempt !== undefined && overlay.attempt > 0 ? (
            <span className="rounded bg-muted px-1 py-0.5 font-mono text-[10px] text-muted-foreground">
              attempt {overlay.attempt}
            </span>
          ) : null}
          {showMetadata && showDuration ? (
            <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
              {formatWorkflowDuration(overlay.durationMs)}
            </span>
          ) : null}
          {showMetadata && overlay.locked === true ? (
            <span className="inline-flex items-center gap-1 rounded bg-muted px-1 py-0.5 text-[10px] text-muted-foreground">
              <LockIcon aria-hidden="true" className="size-2.5" />
              locked
            </span>
          ) : null}
        </div>
      ) : null}
      {overlay.progress === undefined ? null : (
        <WorkflowForeachProgress progress={overlay.progress} />
      )}
      {overlay.errorMessage === undefined ? null : (
        <p
          className="break-words text-[10px] text-destructive leading-snug"
          title={overlay.errorMessage}
        >
          {overlay.errorMessage}
        </p>
      )}
      {overlay.lockedReason === undefined ? null : (
        <p className="break-words text-[10px] text-muted-foreground leading-snug">
          {overlay.lockedReason}
        </p>
      )}
    </div>
  );
}
