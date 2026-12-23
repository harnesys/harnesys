import type { WorkflowLoopNode } from '@harnesys/contracts';
import { deriveExpressionContext } from './context.ts';
import { evaluateCheckedExpression } from './expression-eval.ts';
import type {
  WorkflowExpressionContext,
  WorkflowExpressionOptions,
  WorkflowExpressionPort,
} from './types.ts';
import { WorkflowSemanticError } from './types.ts';

export type LoopDecisionAction = 'run' | 'done' | 'exhausted';

export interface LoopDecision {
  action: LoopDecisionAction;
  /** 0-based index of the current (or just completed) iteration. */
  iteration: number;
  reason?: 'until' | 'while' | 'maxIterations';
}

export interface LoopDecisionInput {
  node: WorkflowLoopNode;
  port: WorkflowExpressionPort;
  context: WorkflowExpressionContext;
  options?: WorkflowExpressionOptions;
}

export interface PlanLoopIterationInput extends LoopDecisionInput {
  completedIterations: number;
}

export interface LoopAfterIterationInput extends LoopDecisionInput {
  iteration: number;
}

export interface LoopAfterIterationDecision {
  done: boolean;
  reason?: 'until';
}

function assertIteration(value: number): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new WorkflowSemanticError({
      code: 'internal_error',
      message: `loop iteration must be a non-negative integer, got ${value}`,
      details: { kind: 'loop_iteration_invalid' },
    });
  }
}

/**
 * Called before running the next body iteration. `while` is checked before each
 * iteration; `until` is only checked after a completed iteration.
 */
export async function planLoopIteration(input: PlanLoopIterationInput): Promise<LoopDecision> {
  const { node, port, context } = input;
  assertIteration(input.completedIterations);
  if (node.while !== undefined) {
    const iterationContext = deriveExpressionContext(context, {
      iteration: input.completedIterations,
    });
    const keepGoing = Boolean(
      await evaluateCheckedExpression(port, node.while, iterationContext, input.options),
    );
    if (!keepGoing) {
      return { action: 'done', iteration: input.completedIterations, reason: 'while' };
    }
  }
  if (input.completedIterations >= node.maxIterations) {
    return {
      action: 'exhausted',
      iteration: input.completedIterations,
      reason: 'maxIterations',
    };
  }
  return { action: 'run', iteration: input.completedIterations };
}

export async function decideLoopAfterIteration(
  input: LoopAfterIterationInput,
): Promise<LoopAfterIterationDecision> {
  const { node, port, context, iteration } = input;
  assertIteration(iteration);
  if (node.until === undefined) {
    return { done: false };
  }
  const iterationContext = deriveExpressionContext(context, { iteration });
  const satisfied = Boolean(
    await evaluateCheckedExpression(port, node.until, iterationContext, input.options),
  );
  if (satisfied) {
    return { done: true, reason: 'until' };
  }
  return { done: false };
}

export function loopHandleForDecision(
  decision: Pick<LoopDecision, 'action'>,
): 'done' | 'exhausted' {
  return decision.action === 'exhausted' ? 'exhausted' : 'done';
}
