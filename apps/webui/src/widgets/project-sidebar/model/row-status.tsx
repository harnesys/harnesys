import type { ReactNode } from 'react';
import type { Thread } from '@/entities/thread';
import { cn } from '@/shared/lib/utils';
import { StatusDot } from '@/shared/ui/status-dot';

export function threadStatusDot(
  thread: Thread,
  running: boolean,
  waiting: boolean,
): ReactNode | null {
  if (running) {
    return <StatusDot tone="live" label="Running" className="size-2" />;
  }
  if (thread.lastError) {
    return <StatusDot tone="danger" label="Error" className="size-2" />;
  }
  if (waiting) {
    return <StatusDot tone="warn" label="Waiting for input" className="size-2" />;
  }
  return null;
}

export type RowActivity = 'running' | 'queued' | 'waiting' | 'error';

const ACTIVITY_LABELS: Record<RowActivity, string> = {
  running: 'Running',
  queued: 'Queued',
  waiting: 'Waiting',
  error: 'Error',
};

const ACTIVITY_CLASSES: Record<RowActivity, string> = {
  running: 'text-live',
  queued: 'text-muted-foreground',
  waiting: 'text-status-warn',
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

export interface FoldStats {
  total: number;
  active: number;
  running: number;
  errors: number;
}

export function foldStats(activities: readonly (RowActivity | null)[]): FoldStats {
  let active = 0;
  let running = 0;
  let errors = 0;
  for (const activity of activities) {
    if (activity === 'error') {
      errors += 1;
    } else if (activity) {
      active += 1;
      if (activity === 'running') {
        running += 1;
      }
    }
  }
  return { total: activities.length, active, running, errors };
}

export function FoldStatsMeta({ stats }: { stats: FoldStats }) {
  return (
    <span className="truncate font-mono text-muted-foreground text-xs leading-4">
      {stats.total} {stats.total === 1 ? 'thread' : 'threads'} ·{' '}
      {stats.running > 0 ? <StatusDot tone="live" label="Running" /> : null} {stats.active} active
      {stats.errors > 0 ? (
        <>
          {' · '}
          <span className="text-destructive">
            {stats.errors} {stats.errors === 1 ? 'error' : 'errors'}
          </span>
        </>
      ) : null}
    </span>
  );
}

export function RowActivityTrailing({
  activity,
  dotClassName = 'size-2',
}: {
  activity: RowActivity | null;
  dotClassName?: string;
}) {
  if (!activity) {
    return null;
  }
  if (activity === 'running') {
    return (
      <span className="flex items-center gap-1">
        <StatusDot tone="live" label="Running" className={dotClassName} />
        <span className={cn('text-[10px] leading-4', ACTIVITY_CLASSES.running)}>Running</span>
      </span>
    );
  }
  return (
    <span className={cn('text-[10px] leading-4', ACTIVITY_CLASSES[activity])}>
      {ACTIVITY_LABELS[activity]}
    </span>
  );
}
