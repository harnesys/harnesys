import type { WorkflowRunError } from '@harnesys/contracts';
import type { WorkflowStepRecord } from '../../../domain/workflow/run/workflow-run.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';

export type ScopeOutcome =
  | { status: 'ok'; output: unknown }
  | { status: 'failed'; error: WorkflowRunError }
  | { status: 'indeterminate'; error: WorkflowRunError }
  | { status: 'cancelled'; error?: WorkflowRunError }
  | { status: 'active' }
  | { status: 'new' };

const ACTIVE_STATUSES = new Set(['queued', 'running', 'waiting', 'waiting_capacity']);

function isDirectScopeChild(scopePrefix: string, pathKey: string): boolean {
  if (!pathKey.startsWith(`${scopePrefix}/`)) {
    return false;
  }
  return !pathKey.slice(scopePrefix.length + 1).includes('/');
}

/**
 * A body graph can still reach an `end` node through an `error` edge after a
 * step failed. That handled failure must not make the item/branch look clean:
 * report the first direct failed/indeterminate step under the scope.
 */
export function directScopeFailureOf(
  session: WorkflowExecutionSession,
  scopePrefix: string,
): WorkflowRunError | undefined {
  const steps = session
    .getStepsUnder(scopePrefix)
    .filter((step) => isDirectScopeChild(scopePrefix, step.pathKey))
    .sort(
      (left, right) =>
        (left.startedAt ?? '').localeCompare(right.startedAt ?? '') ||
        left.pathKey.localeCompare(right.pathKey),
    );
  const failed = steps.find((step) => step.status === 'failed' || step.status === 'indeterminate');
  if (failed === undefined) {
    return undefined;
  }
  return (
    failed.error ?? {
      code: failed.status === 'indeterminate' ? 'indeterminate' : 'internal_error',
      message: `step ${failed.pathKey} failed`,
      nodeId: failed.nodeId,
      pathKey: failed.pathKey,
    }
  );
}

export function scopeOutcomeOf(
  session: WorkflowExecutionSession,
  scopePrefix: string,
): ScopeOutcome {
  const steps = session
    .getStepsUnder(scopePrefix)
    .filter((step) => isDirectScopeChild(scopePrefix, step.pathKey))
    .sort((left, right) => (left.settledAt ?? '').localeCompare(right.settledAt ?? ''));
  const endSteps = steps.filter((step) => step.nodeType === 'end' && step.status === 'ok');
  if (endSteps.length > 0) {
    const lastEnd = endSteps[endSteps.length - 1] as WorkflowStepRecord;
    return { status: 'ok', output: lastEnd.output ?? null };
  }
  const indeterminate = steps.find((step) => step.status === 'indeterminate');
  if (indeterminate !== undefined) {
    return {
      status: 'indeterminate',
      error: indeterminate.error ?? {
        code: 'indeterminate',
        message: `step ${indeterminate.pathKey} is indeterminate`,
        pathKey: indeterminate.pathKey,
      },
    };
  }
  const failed = steps.find((step) => step.status === 'failed');
  if (failed !== undefined) {
    return {
      status: 'failed',
      error: failed.error ?? {
        code: 'internal_error',
        message: `step ${failed.pathKey} failed`,
        pathKey: failed.pathKey,
      },
    };
  }
  const cancelled = steps.find((step) => step.status === 'cancelled');
  if (cancelled !== undefined) {
    return {
      status: 'cancelled',
      ...(cancelled.error === null ? {} : { error: cancelled.error }),
    };
  }
  if (steps.some((step) => ACTIVE_STATUSES.has(step.status))) {
    return { status: 'active' };
  }
  if (steps.length > 0) {
    const last = steps[steps.length - 1] as WorkflowStepRecord;
    return { status: 'ok', output: last.output ?? null };
  }
  return { status: 'new' };
}
