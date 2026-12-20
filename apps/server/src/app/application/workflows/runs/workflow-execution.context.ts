import type { WorkflowStepContextValue } from 'harnesys';
import type { WorkflowStepRecord } from '../../../domain/workflow/run/workflow-run.ts';

export function toExpressionContextValue(step: WorkflowStepRecord): WorkflowStepContextValue {
  const value: WorkflowStepContextValue = {
    status: step.status,
    error: step.error,
  };
  if (step.output !== undefined) {
    value.output = step.output;
  }
  return value;
}
