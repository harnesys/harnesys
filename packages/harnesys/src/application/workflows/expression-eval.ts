import { extractExpressionReferences } from './references.ts';
import {
  type WorkflowExpressionContext,
  type WorkflowExpressionOptions,
  type WorkflowExpressionPort,
  WorkflowSemanticError,
} from './types.ts';

/**
 * Evaluates an expression after checking that every statically referenced
 * `steps.<id>` exists in this scope. A missing step is a predictable workflow
 * error (`step_not_executed`), not a sandbox TypeError or a stale value.
 */
export async function evaluateCheckedExpression(
  port: WorkflowExpressionPort,
  expression: string,
  context: WorkflowExpressionContext,
  options?: WorkflowExpressionOptions,
): Promise<unknown> {
  for (const reference of extractExpressionReferences(expression)) {
    if (reference.dynamicTail) {
      continue;
    }
    const root = reference.segments[0];
    const stepId = reference.segments[1];
    if (root !== 'steps' || typeof stepId !== 'string' || stepId.length === 0) {
      continue;
    }
    if (!Object.hasOwn(context.steps, stepId)) {
      throw new WorkflowSemanticError({
        code: 'step_not_executed',
        message: `expression references step "${stepId}", which has not executed in this scope`,
        details: { expression, stepId },
      });
    }
    const readsOutput = reference.segments[2] === 'output';
    const step = context.steps[stepId];
    const readableStatus =
      step?.status === undefined ||
      step?.status === 'ok' ||
      step?.status === 'failed' ||
      step?.status === 'indeterminate';
    if (readsOutput && step !== undefined && (step.output === undefined || !readableStatus)) {
      throw new WorkflowSemanticError({
        code: 'step_not_executed',
        message: `expression references output of step "${stepId}", which did not produce output in this scope (status: ${step.status ?? 'unknown'})`,
        details: { expression, stepId, stepStatus: step.status ?? null },
      });
    }
  }
  return await port.evaluateExpression(expression, context, options);
}
