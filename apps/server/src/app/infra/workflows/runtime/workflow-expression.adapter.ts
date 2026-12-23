import type { WorkflowErrorCode } from '@harnesys/contracts';
import {
  evaluateExpression,
  evaluateTransform,
  isSandboxError,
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

const DETAIL_SOURCE_LIMIT = 400;

function sourceDetail(source: string): string {
  if (source.length <= DETAIL_SOURCE_LIMIT) {
    return source;
  }
  return `${source.slice(0, DETAIL_SOURCE_LIMIT)}…[truncated ${source.length - DETAIL_SOURCE_LIMIT} chars]`;
}

function sandboxErrorCode(
  sandboxCode: string,
  kind: 'expression' | 'transform',
): WorkflowErrorCode {
  if (kind === 'transform') {
    return sandboxCode === 'timeout' ? 'transform_timeout' : 'transform_failed';
  }
  if (sandboxCode === 'syntax_error') {
    return 'expression_compile_failed';
  }
  return 'expression_evaluation_failed';
}

function sandboxErrorMessage(
  sandboxCode: string,
  detail: string,
  kind: 'expression' | 'transform',
): string {
  if (sandboxCode === 'timeout') {
    return `workflow ${kind === 'transform' ? 'transform' : 'expression'} timed out`;
  }
  if (kind === 'transform') {
    return `workflow expression/transform failed (${sandboxCode}): ${detail}`;
  }
  return `workflow expression failed (${sandboxCode}): ${detail}`;
}

function mapSandboxError(error: unknown, source: string, kind: 'expression' | 'transform'): never {
  if (!isSandboxError(error)) {
    throw error;
  }
  const details: Record<string, unknown> = {
    sandboxCode: error.code,
    stage: error.stage,
    expression: sourceDetail(source),
    sourceChars: source.length,
  };
  if (error.path !== undefined) {
    details.path = error.path;
  }
  if (error.guestError !== undefined) {
    details.guestError = error.guestError;
  }
  throw new WorkflowSemanticError({
    code: sandboxErrorCode(error.code, kind),
    message: sandboxErrorMessage(error.code, error.message, kind),
    details,
  });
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
      return mapSandboxError(error, expression, 'expression');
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
      return mapSandboxError(error, source, 'transform');
    }
  },
};

/** Adapts the pure core expression port to the QuickJS sandbox module. */
export function createWorkflowExpressionPort(): WorkflowExpressionPort {
  return expressionPort;
}
