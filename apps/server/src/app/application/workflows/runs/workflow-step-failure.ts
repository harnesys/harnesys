import type { WorkflowNode, WorkflowRunError } from '@harnesys/contracts';
import { resolveStepFailure, type WorkflowFailureKind } from 'harnesys';
import { budgetStopReasonOf, isNonRetryableBudgetError } from './workflow-node-budget.ts';

export function failureResolution(input: {
  node: WorkflowNode;
  attempt: number;
  failure: WorkflowFailureKind;
  error: WorkflowRunError;
  hasErrorEdge: boolean;
  pathKey: string;
}) {
  if (isNonRetryableBudgetError(input.error)) {
    if (input.hasErrorEdge) {
      return { action: 'error-edge' as const, handle: 'error' as const, error: input.error };
    }
    return {
      action: 'fail' as const,
      stopReason: budgetStopReasonOf(input.error),
      error: input.error,
    };
  }
  return resolveStepFailure({
    node: input.node,
    failedAttempt: input.attempt,
    failure: input.failure,
    error: input.error,
    hasErrorEdge: input.hasErrorEdge,
    pathKey: input.pathKey,
  });
}
