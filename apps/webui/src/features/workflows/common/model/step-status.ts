import type { WorkflowRunStatus, WorkflowStepStatus } from '@harnesys/contracts';
import type { WorkflowForeachProgressView } from './graph-types';
import type { WorkflowStatusTone } from './step-status-types';

export type { WorkflowStatusTone } from './step-status-types';

export interface WorkflowStatusVisual {
  label: string;
  tone: WorkflowStatusTone;
}

export const WORKFLOW_STEP_STATUS_VISUALS: Record<WorkflowStepStatus, WorkflowStatusVisual> = {
  queued: { label: 'Queued', tone: 'idle' },
  running: { label: 'Running', tone: 'live' },
  waiting: { label: 'Waiting', tone: 'wait' },
  waiting_capacity: { label: 'Waiting for capacity', tone: 'warn' },
  ok: { label: 'OK', tone: 'ok' },
  failed: { label: 'Failed', tone: 'danger' },
  skipped: { label: 'Skipped', tone: 'off' },
  cancelled: { label: 'Cancelled', tone: 'off' },
  indeterminate: { label: 'Indeterminate', tone: 'warn' },
};

export const WORKFLOW_RUN_STATUS_VISUALS: Record<WorkflowRunStatus, WorkflowStatusVisual> = {
  queued: { label: 'Queued', tone: 'idle' },
  running: { label: 'Running', tone: 'live' },
  waiting: { label: 'Waiting', tone: 'wait' },
  waiting_capacity: { label: 'Waiting for capacity', tone: 'warn' },
  paused: { label: 'Paused', tone: 'warn' },
  completed: { label: 'Completed', tone: 'ok' },
  failed: { label: 'Failed', tone: 'danger' },
  cancelled: { label: 'Cancelled', tone: 'off' },
  timeout: { label: 'Timed out', tone: 'danger' },
};

export function workflowStepStatusVisual(status: WorkflowStepStatus): WorkflowStatusVisual {
  return WORKFLOW_STEP_STATUS_VISUALS[status];
}

export function workflowRunStatusVisual(status: WorkflowRunStatus): WorkflowStatusVisual {
  return WORKFLOW_RUN_STATUS_VISUALS[status];
}

export interface WorkflowForeachCounts {
  total: number;
  ok: number;
  failed: number;
  running: number;
  waiting: number;
  queued: number;
  skipped: number;
  cancelled: number;
  indeterminate: number;
}

export interface WorkflowForeachSummary {
  total: number;
  done: number;
  percent: number;
  counts: WorkflowForeachCounts;
  status: WorkflowStepStatus;
}

const TERMINAL: ReadonlySet<WorkflowStepStatus> = new Set([
  'ok',
  'failed',
  'skipped',
  'cancelled',
  'indeterminate',
]);

function emptyCounts(total: number): WorkflowForeachCounts {
  return {
    total,
    ok: 0,
    failed: 0,
    running: 0,
    waiting: 0,
    queued: total,
    skipped: 0,
    cancelled: 0,
    indeterminate: 0,
  };
}

function countStatus(counts: WorkflowForeachCounts, status: WorkflowStepStatus): void {
  if (status === 'waiting') {
    counts.waiting += 1;
  } else if (status === 'waiting_capacity') {
    counts.waiting += 1;
  } else {
    counts[status] += 1;
  }
  if (counts.queued > 0) {
    counts.queued -= 1;
  }
}

function aggregateStatus(
  counts: WorkflowForeachCounts,
  parentStatus: WorkflowStepStatus | undefined,
): WorkflowStepStatus {
  if (counts.indeterminate > 0 || parentStatus === 'indeterminate') {
    return 'indeterminate';
  }
  if (counts.failed > 0 || parentStatus === 'failed') {
    return 'failed';
  }
  if (counts.waiting > 0 || parentStatus === 'waiting' || parentStatus === 'waiting_capacity') {
    return 'waiting';
  }
  if (counts.running > 0 || parentStatus === 'running') {
    return 'running';
  }
  if (parentStatus === 'cancelled' && counts.ok === 0) {
    return 'cancelled';
  }
  if (parentStatus === 'skipped') {
    return 'skipped';
  }
  const terminalCount = counts.ok + counts.skipped + counts.cancelled;
  if (terminalCount < counts.total) {
    if (parentStatus !== undefined) {
      return parentStatus;
    }
    if (counts.ok > 0 || counts.skipped > 0 || counts.cancelled > 0) {
      return 'running';
    }
    return 'queued';
  }
  if (counts.ok === 0 && counts.cancelled > 0) {
    return 'cancelled';
  }
  if (counts.ok === 0 && counts.skipped > 0) {
    return 'skipped';
  }
  return 'ok';
}

export function summarizeForeachStatuses(
  statuses: readonly (WorkflowStepStatus | undefined)[],
  total?: number,
  parentStatus?: WorkflowStepStatus,
): WorkflowForeachSummary {
  const effectiveTotal = Math.max(total ?? statuses.length, statuses.length);
  const counts = emptyCounts(effectiveTotal);
  for (const status of statuses) {
    if (status !== undefined) {
      countStatus(counts, status);
    }
  }
  const done = counts.ok + counts.failed + counts.skipped + counts.cancelled + counts.indeterminate;
  let percent = 0;
  if (effectiveTotal === 0) {
    percent = parentStatus === 'ok' ? 100 : 0;
  } else {
    percent = Math.round((done / effectiveTotal) * 100);
  }
  return {
    total: effectiveTotal,
    done,
    percent,
    counts,
    status: aggregateStatus(counts, parentStatus),
  };
}

export function foreachProgressView(summary: WorkflowForeachSummary): WorkflowForeachProgressView {
  return {
    done: summary.done,
    total: summary.total,
    failed: summary.counts.failed,
    running: summary.counts.running,
    status: summary.status,
  };
}

export function isTerminalWorkflowStepStatus(status: WorkflowStepStatus): boolean {
  return TERMINAL.has(status);
}

export function formatWorkflowDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) {
    return '—';
  }
  if (ms < 1000) {
    return `${Math.round(ms)}ms`;
  }
  if (ms < 60_000) {
    const seconds = ms / 1000;
    return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)}s`;
  }
  if (ms < 3_600_000) {
    const minutes = Math.floor(ms / 60_000);
    const seconds = Math.round((ms % 60_000) / 1000);
    return `${minutes}m ${seconds}s`;
  }
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.round((ms % 3_600_000) / 60_000);
  return `${hours}h ${minutes}m`;
}
