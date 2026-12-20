import { evaluateExpression, evaluateTransform, isSandboxError } from 'harnesys';
import {
  type WorkflowExpressionContext,
  type WorkflowExpressionOptions,
  type WorkflowExpressionPort,
  WorkflowSemanticError,
} from 'harnesys';

function sandboxOptions(options: WorkflowExpressionOptions | undefined) {
  const limits = options?.limits;
  return {
    ...(options?.now === undefined ? {} : { now: options.now }),
    ...(options?.randomSeed === undefined ? {} : { randomSeed: options.randomSeed }),
    ...(options?.signal === undefined ? {} : { signal: options.signal }),
    ...(limits === undefined
      ? {}
      : {
          timeoutMs: limits.timeoutMs,
          memoryBytes: limits.memoryMb * 1024 * 1024,
          maxInputBytes: limits.maxInputBytes,
          maxOutputBytes: limits.maxOutputBytes,
        }),
  };
}

function mapSandboxError(error: unknown, expression: string): never {
  if (isSandboxError(error)) {
    const timedOut = error.code === 'timeout';
    throw new WorkflowSemanticError({
      code: timedOut ? 'transform_timeout' : 'transform_failed',
      message:
        error.code === 'timeout'
          ? 'workflow expression/transform timed out'
          : `workflow expression/transform failed (${error.code}): ${error.message}`,
      details: {
        sandboxCode: error.code,
        stage: error.stage,
        ...(error.path === undefined ? {} : { path: error.path }),
        ...(error.guestError === undefined ? {} : { guestError: error.guestError }),
        expression: expression.slice(0, 200),
      },
    });
  }
  throw error;
}

const expressionPort: WorkflowExpressionPort = {
  async evaluateExpression(
    expression: string,
    context: WorkflowExpressionContext,
    options?: WorkflowExpressionOptions,
  ): Promise<unknown> {
    try {
      return await evaluateExpression(expression, context, sandboxOptions(options));
    } catch (error) {
      return mapSandboxError(error, expression);
    }
  },
  async evaluateTransform(
    source: string,
    context: WorkflowExpressionContext,
    options?: WorkflowExpressionOptions & { seed?: number },
  ): Promise<unknown> {
    try {
      return await evaluateTransform(source, context, {
        ...sandboxOptions(options),
        ...(options?.randomSeed === undefined && options?.seed !== undefined
          ? { randomSeed: options.seed }
          : {}),
      });
    } catch (error) {
      return mapSandboxError(error, source);
    }
  },
};

/** Adapts the pure core expression port to the QuickJS sandbox module. */
export function createWorkflowExpressionPort(): WorkflowExpressionPort {
  return expressionPort;
}
