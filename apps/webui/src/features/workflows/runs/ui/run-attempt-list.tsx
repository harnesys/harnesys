import type { WorkflowAttempt, WorkflowAttemptStatus } from '@harnesys/contracts';
import { Badge } from '@/shared/ui/badge';
import { StatusDot, type StatusDotTone } from '@/shared/ui/status-dot';
import {
  formatCacheTokens,
  formatRunDuration,
  formatTokenCount,
  formatWorkflowUsd,
  sumAttemptUsage,
} from '../model/run-format';

interface AttemptVisual {
  label: string;
  tone: StatusDotTone;
}

const ATTEMPT_VISUALS: Record<WorkflowAttemptStatus, AttemptVisual> = {
  running: { label: 'Running', tone: 'live' },
  ok: { label: 'OK', tone: 'ok' },
  failed: { label: 'Failed', tone: 'danger' },
  cancelled: { label: 'Cancelled', tone: 'off' },
  timeout: { label: 'Timed out', tone: 'danger' },
  stalled: { label: 'Stalled', tone: 'warn' },
  indeterminate: { label: 'Indeterminate', tone: 'warn' },
};

function attemptDuration(attempt: WorkflowAttempt, now: number): number | null {
  if (attempt.durationMs !== undefined && attempt.durationMs !== null) {
    return attempt.durationMs;
  }
  const start = Date.parse(attempt.startedAt);
  if (Number.isNaN(start)) {
    return null;
  }
  const end = attempt.settledAt === null ? now : Date.parse(attempt.settledAt);
  return Number.isNaN(end) ? null : Math.max(0, end - start);
}

function attemptChildRefs(attempt: WorkflowAttempt): string[] {
  const refs: string[] = [];
  if (attempt.childRunId) {
    refs.push(`run ${attempt.childRunId.slice(0, 8)}…`);
  }
  if (attempt.childThreadId) {
    refs.push(`thread ${attempt.childThreadId.slice(0, 8)}…`);
  }
  if (attempt.childWorkflowRunId) {
    refs.push(`subflow ${attempt.childWorkflowRunId.slice(0, 8)}…`);
  }
  if (attempt.scriptRunId) {
    refs.push(`script ${attempt.scriptRunId.slice(0, 8)}…`);
  }
  if (attempt.humanTaskId) {
    refs.push(`human ${attempt.humanTaskId.slice(0, 8)}…`);
  }
  return refs;
}

export interface RunAttemptListProps {
  attempts: readonly WorkflowAttempt[];
  now: number;
}

export function RunAttemptList({ attempts, now }: RunAttemptListProps) {
  if (attempts.length === 0) {
    return (
      <p className="text-muted-foreground text-xs" data-testid="run-attempts-empty">
        No attempts recorded yet.
      </p>
    );
  }
  const totals = sumAttemptUsage(attempts);
  const sorted = [...attempts].sort((left, right) => right.attempt - left.attempt);
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="run-attempts">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        <span>{attempts.length} attempts</span>
        <span className="font-mono tabular-nums">{formatWorkflowUsd(totals.costUsd)}</span>
        <span className="font-mono tabular-nums">{formatTokenCount(totals.tokens)} tokens</span>
        <span className="font-mono tabular-nums">
          cache {formatCacheTokens(totals.cacheReadTokens, totals.cacheWriteTokens)}
        </span>
      </div>
      <ol className="flex min-w-0 flex-col gap-2">
        {sorted.map((attempt) => {
          const visual = ATTEMPT_VISUALS[attempt.status];
          const refs = attemptChildRefs(attempt);
          return (
            <li
              key={attempt.id}
              className="flex min-w-0 flex-col gap-1 rounded-md border p-2"
              data-testid={`run-attempt-${attempt.attempt}`}
              data-status={attempt.status}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[11px]">attempt {attempt.attempt}</span>
                <Badge
                  variant="outline"
                  className="gap-1.5 font-normal"
                  data-status={attempt.status}
                >
                  <StatusDot tone={visual.tone} label={visual.label} />
                  {visual.label}
                </Badge>
                <span className="ml-auto font-mono text-[10px] text-muted-foreground tabular-nums">
                  {formatRunDuration(attemptDuration(attempt, now))}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-muted-foreground">
                <span className="font-mono">{formatWorkflowUsd(attempt.costUsd)}</span>
                <span className="font-mono">{formatTokenCount(attempt.tokens)} tokens</span>
                <span className="font-mono">
                  {formatCacheTokens(attempt.cacheReadTokens, attempt.cacheWriteTokens)}
                </span>
                {attempt.stallReason === null || attempt.stallReason === undefined ? null : (
                  <span className="text-amber-600 dark:text-amber-400">
                    stall: {attempt.stallReason}
                  </span>
                )}
              </div>
              {attempt.error === null || attempt.error === undefined ? null : (
                <p className="break-words text-destructive text-xs">
                  {attempt.error.code}: {attempt.error.message}
                </p>
              )}
              {refs.length === 0 ? null : (
                <p className="truncate font-mono text-[10px] text-muted-foreground">
                  {refs.join(' · ')}
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
