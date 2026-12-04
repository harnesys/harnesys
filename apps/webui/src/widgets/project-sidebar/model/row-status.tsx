import type { ReactNode } from 'react';
import type { Thread } from '@/entities/thread';
import { cn } from '@/shared/lib/utils';

export type RowRunStatus = 'running' | 'waiting' | null;

export function runStatus(running: boolean, waiting: boolean): RowRunStatus {
  if (running) {
    return 'running';
  }
  if (waiting) {
    return 'waiting';
  }
  return null;
}

export function threadStatusDot(
  thread: Thread,
  running: boolean,
  waiting: boolean,
): ReactNode | null {
  if (running) {
    return (
      <span
        title="running"
        className="relative inline-flex size-2 shrink-0 animate-pulse rounded-full bg-live"
      >
        <span className="sr-only">running</span>
      </span>
    );
  }
  if (thread.lastError) {
    return (
      <span
        title="error"
        className="relative inline-flex size-2 shrink-0 rounded-full bg-destructive"
      >
        <span className="sr-only">error</span>
      </span>
    );
  }
  if (waiting) {
    return (
      <span
        title="waiting"
        className="relative inline-flex size-2 shrink-0 rounded-full bg-amber-400"
      >
        <span className="sr-only">waiting</span>
      </span>
    );
  }
  return null;
}

export function rowStatusDot(status: RowRunStatus, unread: boolean): ReactNode | null {
  if (status) {
    return (
      <span
        title={status}
        className={cn(
          'relative inline-flex size-1.5 shrink-0 rounded-full',
          status === 'running' && 'animate-pulse',
          status === 'running' ? 'bg-live' : 'bg-live/60',
        )}
      >
        <span className="sr-only">{status}</span>
      </span>
    );
  }
  if (unread) {
    return (
      <span title="unread" className="relative inline-flex size-1.5 shrink-0 rounded-full bg-live">
        <span className="sr-only">unread</span>
      </span>
    );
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
  waiting: 'text-amber-400',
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

export function highestActivity(activities: readonly (RowActivity | null)[]): RowActivity | null {
  const priority: readonly RowActivity[] = ['running', 'error', 'waiting', 'queued'];
  for (const activity of priority) {
    if (activities.includes(activity)) {
      return activity;
    }
  }
  return null;
}

export function RowActivityTrailing({ activity }: { activity: RowActivity | null }) {
  if (!activity) {
    return null;
  }
  return (
    <span className={cn('text-[10px] leading-4', ACTIVITY_CLASSES[activity])}>
      {ACTIVITY_LABELS[activity]}
    </span>
  );
}
