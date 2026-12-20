import type { WorkflowRunError, WorkflowStepStatus } from '@harnesys/contracts';
import type { WorkflowNodeOverlay } from './graph-types';
import { summarizeForeachStatuses } from './step-status';

export interface WorkflowStepOverlaySource {
  status: WorkflowStepStatus;
  currentAttempt?: number;
  error?: WorkflowRunError | null;
  startedAt?: string | null;
  settledAt?: string | null;
}

export interface WorkflowOverlayOptions {
  now?: number | string;
  locked?: boolean;
  lockedReason?: string;
}

function endTimestamp(settledAt: string | null | undefined, now: number | string): number {
  if (settledAt !== null && settledAt !== undefined) {
    return Date.parse(settledAt);
  }
  if (typeof now === 'number') {
    return now;
  }
  return Date.parse(now);
}

export function workflowStepDurationMs(
  startedAt: string | null | undefined,
  settledAt: string | null | undefined,
  now: number | string = Date.now(),
): number | null {
  if (startedAt === null || startedAt === undefined) {
    return null;
  }
  const start = Date.parse(startedAt);
  if (Number.isNaN(start)) {
    return null;
  }
  const end = endTimestamp(settledAt, now);
  if (Number.isNaN(end)) {
    return null;
  }
  return Math.max(0, end - start);
}

export function workflowNodeOverlayFromStep(
  step: WorkflowStepOverlaySource,
  options: WorkflowOverlayOptions = {},
): WorkflowNodeOverlay {
  const overlay: WorkflowNodeOverlay = {
    status: step.status,
    ...(step.currentAttempt !== undefined ? { attempt: step.currentAttempt } : {}),
    durationMs: workflowStepDurationMs(step.startedAt, step.settledAt, options.now),
  };
  if (step.error !== null && step.error !== undefined) {
    overlay.errorMessage = step.error.message;
  }
  if (options.locked === true) {
    overlay.locked = true;
  }
  if (options.lockedReason !== undefined) {
    overlay.lockedReason = options.lockedReason;
  }
  return overlay;
}

export function workflowForeachOverlay(
  statuses: readonly (WorkflowStepStatus | undefined)[],
  total?: number,
  parentStatus?: WorkflowStepStatus,
): WorkflowNodeOverlay {
  const summary = summarizeForeachStatuses(statuses, total, parentStatus);
  return {
    status: summary.status,
    progress: {
      done: summary.done,
      total: summary.total,
      failed: summary.counts.failed,
      running: summary.counts.running,
      status: summary.status,
    },
  };
}
