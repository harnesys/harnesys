import type { WorkflowRun } from '@harnesys/contracts';
import type { Thread } from '@/entities/thread';
import { cn } from '@/shared/lib/utils';

export type RowActivity = 'running' | 'queued' | 'waiting' | 'paused' | 'error';

const ACTIVITY_LABELS: Record<RowActivity, string> = {
  running: 'Running',
  queued: 'Queued',
  waiting: 'Waiting',
  paused: 'Paused',
  error: 'Error',
};

const ACTIVITY_TEXT_CLASSES: Record<RowActivity, string> = {
  running: 'text-live',
  queued: 'text-muted-foreground',
  waiting: 'text-status-warn',
  paused: 'text-muted-foreground',
  error: 'text-destructive',
};

export function threadActivity(
  thread: Thread,
  running: boolean,
  waiting: boolean,
): RowActivity | null {
  if (running || thread.activeRun?.status === 'running') {
    return 'running';
  }
  if (thread.lastError) {
    return 'error';
  }
  if (
    waiting ||
    thread.activeRun?.status === 'waiting' ||
    thread.activeRun?.status === 'needs_input'
  ) {
    return 'waiting';
  }
  if (thread.activeRun?.status === 'queued') {
    return 'queued';
  }
  return null;
}

export function workflowRunActivity(run: Pick<WorkflowRun, 'status'>): RowActivity | null {
  switch (run.status) {
    case 'running':
      return 'running';
    case 'waiting':
    case 'waiting_capacity':
      return 'waiting';
    case 'paused':
      return 'paused';
    case 'queued':
      return 'queued';
    case 'failed':
    case 'timeout':
      return 'error';
    case 'completed':
    case 'cancelled':
      return null;
  }
}

function LiveBars() {
  return (
    <span aria-hidden className="live-bars inline-flex h-2.5 shrink-0 items-center gap-[2px]">
      <span className="h-full w-[2px] rounded-full bg-current" />
      <span className="h-full w-[2px] rounded-full bg-current" />
      <span className="h-full w-[2px] rounded-full bg-current" />
    </span>
  );
}

export interface FoldStats {
  total: number;
  running: number;
  waiting: number;
  queued: number;
  errors: number;
}

export function foldStats(activities: readonly (RowActivity | null)[]): FoldStats {
  const stats: FoldStats = {
    total: activities.length,
    running: 0,
    waiting: 0,
    queued: 0,
    errors: 0,
  };
  for (const activity of activities) {
    if (activity === 'error') {
      stats.errors += 1;
    } else if (activity === 'running') {
      stats.running += 1;
    } else if (activity === 'waiting') {
      stats.waiting += 1;
    } else if (activity === 'queued') {
      stats.queued += 1;
    }
  }
  return stats;
}

export function FoldStatsTotal({ stats }: { stats: FoldStats }) {
  return (
    <span className="shrink-0">
      {stats.total} {stats.total === 1 ? 'thread' : 'threads'}
    </span>
  );
}

export function FoldStatsTrailing({ stats }: { stats: FoldStats }) {
  const states: { key: RowActivity; count: number; label: string }[] = [
    { key: 'error', count: stats.errors, label: stats.errors === 1 ? 'error' : 'errors' },
    { key: 'waiting', count: stats.waiting, label: 'waiting' },
    { key: 'running', count: stats.running, label: 'running' },
    { key: 'queued', count: stats.queued, label: 'queued' },
  ];
  const activeStates = states.filter((state) => state.count > 0);
  if (activeStates.length === 0) {
    return null;
  }
  return (
    <span className="flex shrink-0 items-center gap-1.5 font-mono text-xs leading-4">
      {activeStates.map((state, index) => (
        <span key={state.key} className="flex shrink-0 items-center gap-1">
          {index > 0 ? (
            <span aria-hidden className="text-muted-foreground/40">
              ·
            </span>
          ) : null}
          <span className={cn('flex items-center gap-1', ACTIVITY_TEXT_CLASSES[state.key])}>
            {state.key === 'running' ? <LiveBars /> : null}
            {state.count} {state.label}
          </span>
        </span>
      ))}
    </span>
  );
}

export function RowActivityTrailing({
  activity,
  title,
  testId,
}: {
  activity: RowActivity | null;
  title?: string;
  testId?: string;
}) {
  if (!activity) {
    return null;
  }
  return (
    <span
      title={title}
      data-testid={testId}
      className={cn(
        'flex shrink-0 items-center gap-1.5 font-medium text-[11px]',
        ACTIVITY_TEXT_CLASSES[activity],
      )}
    >
      {activity === 'running' ? <LiveBars /> : null}
      {ACTIVITY_LABELS[activity]}
    </span>
  );
}
