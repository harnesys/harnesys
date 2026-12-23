import type {
  BranchNode,
  TransformNode,
  WorkflowRunError,
  WorkflowRunErrorCode,
} from '@harnesys/contracts';
import {
  branchNoMatchError,
  decideBranch,
  evaluateCondition,
  extractExpressionReferences,
  validateJsonSchemaValue,
  type WorkflowExpressionContext,
  type WorkflowExpressionPort,
  WorkflowSemanticError,
} from 'harnesys';
import type { AttemptContext, AttemptOutcome } from './workflow-node-context.ts';

export interface TransformHandlerDeps {
  expressions: WorkflowExpressionPort;
}

const TRANSFORM_CODE_DETAIL_LIMIT = 400;

function transformCodeDetail(code: string): string {
  if (code.length <= TRANSFORM_CODE_DETAIL_LIMIT) {
    return code;
  }
  return `${code.slice(0, TRANSFORM_CODE_DETAIL_LIMIT)}…[truncated ${code.length - TRANSFORM_CODE_DETAIL_LIMIT} chars]`;
}

function stepReferenceParts(
  reference: ReturnType<typeof extractExpressionReferences>[number],
): { stepId: string; readsOutput: boolean } | undefined {
  if (reference.dynamicTail) {
    return undefined;
  }
  const segments =
    reference.segments[0] === 'ctx' ? reference.segments.slice(1) : reference.segments;
  if (segments[0] !== 'steps') {
    return undefined;
  }
  const stepId = segments[1];
  if (typeof stepId !== 'string' || stepId.length === 0) {
    return undefined;
  }
  return { stepId, readsOutput: segments[2] === 'output' };
}

function transformStepReferenceError(
  code: string,
  reference: ReturnType<typeof extractExpressionReferences>[number],
  context: WorkflowExpressionContext,
): WorkflowSemanticError | undefined {
  const parts = stepReferenceParts(reference);
  if (parts === undefined) {
    return undefined;
  }
  if (!Object.hasOwn(context.steps, parts.stepId)) {
    return new WorkflowSemanticError({
      code: 'step_not_executed',
      message: `transform references step "${parts.stepId}", which has not executed in this scope`,
      details: { stepId: parts.stepId, expression: transformCodeDetail(code) },
    });
  }
  const step = context.steps[parts.stepId];
  if (!parts.readsOutput || step === undefined) {
    return undefined;
  }
  const readableStatus =
    step.status === undefined ||
    step.status === 'ok' ||
    step.status === 'failed' ||
    step.status === 'indeterminate';
  if (step.output !== undefined && readableStatus) {
    return undefined;
  }
  return new WorkflowSemanticError({
    code: 'step_not_executed',
    message: `transform references output of step "${parts.stepId}", which did not produce output in this scope (status: ${step.status ?? 'unknown'})`,
    details: {
      stepId: parts.stepId,
      stepStatus: step.status ?? null,
      expression: transformCodeDetail(code),
    },
  });
}

function assertTransformStepReferences(code: string, context: WorkflowExpressionContext): void {
  for (const reference of extractExpressionReferences(code)) {
    const error = transformStepReferenceError(code, reference, context);
    if (error !== undefined) {
      throw error;
    }
  }
}

export async function executeTransformAttempt(
  ctx: AttemptContext,
  deps: TransformHandlerDeps,
): Promise<AttemptOutcome> {
  const node = ctx.node as TransformNode;
  if (node.inputSchema !== undefined) {
    const validation = validateJsonSchemaValue(node.inputSchema, ctx.input);
    if (!validation.ok) {
      return failed(
        ctx,
        'transform_failed',
        `transform input does not match inputSchema: ${formatErrors(validation.errors)}`,
        validation.errors,
      );
    }
  }
  const options = expressionOptions(ctx);
  try {
    if (node.when !== undefined) {
      const proceed = await evaluateCondition(
        node.when,
        deps.expressions,
        ctx.expressionContext,
        options,
      );
      if (!proceed) {
        return { kind: 'skipped', output: null };
      }
    }
    if (deps.expressions.evaluateTransform !== undefined) {
      assertTransformStepReferences(node.code, ctx.expressionContext);
    }
    const output = await deps.expressions.evaluateTransform?.(node.code, ctx.expressionContext, {
      ...options,
      ...(node.seed === undefined ? {} : { seed: node.seed }),
    });
    if (deps.expressions.evaluateTransform === undefined) {
      return failed(
        ctx,
        'transform_failed',
        'workflow expression port does not support transforms',
      );
    }
    return { kind: 'ok', output };
  } catch (error) {
    return transformErrorOutcome(ctx, error);
  }
}

function transformErrorOutcome(ctx: AttemptContext, error: unknown): AttemptOutcome {
  if (error instanceof WorkflowSemanticError) {
    if (error.code === 'transform_timeout') {
      return {
        kind: 'failed',
        error: { ...errorToRunError(error) },
        failureKind: 'timeout',
      };
    }
    return { kind: 'failed', error: { ...errorToRunError(error) }, failureKind: 'failed' };
  }
  return failed(ctx, 'transform_failed', error instanceof Error ? error.message : String(error));
}

export async function executeBranchAttempt(
  ctx: AttemptContext,
  deps: TransformHandlerDeps,
): Promise<AttemptOutcome> {
  const node = ctx.node as BranchNode;
  const compiled = ctx.graph.nodes[node.id];
  const hasDefaultEdge = compiled?.route.default !== undefined;
  try {
    const decision = await decideBranch(
      node,
      deps.expressions,
      ctx.expressionContext,
      expressionOptions(ctx),
    );
    if (decision.handle === 'default' && !hasDefaultEdge) {
      const error = branchNoMatchError(node, ctx.pathKey);
      return {
        kind: 'failed',
        error: {
          code: 'branch_no_match',
          message: error.message,
          nodeId: node.id,
          pathKey: ctx.pathKey,
        },
        failureKind: 'failed',
      };
    }
    return {
      kind: 'ok',
      output: {
        handle: decision.handle,
        caseId: decision.caseId ?? null,
        matched: decision.matched,
        value: decision.value ?? null,
      },
    };
  } catch (error) {
    if (error instanceof WorkflowSemanticError) {
      return {
        kind: 'failed',
        error: errorToRunError(error, node.id, ctx.pathKey),
        failureKind: error.code === 'expression_compile_failed' ? 'invalid-output' : 'failed',
      };
    }
    return failed(
      ctx,
      'branch_no_match',
      `branch "${node.id}" condition evaluation failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function expressionOptions(ctx: AttemptContext) {
  const node = ctx.node;
  const startIso = ctx.session.run.startedAt ?? ctx.session.run.createdAt;
  const startedMs = Date.parse(startIso);
  const seedBase = `${ctx.session.run.id}:${ctx.pathKey}:${ctx.attempt.attempt}`;
  const limits = node.type === 'transform' ? node.limits : undefined;
  return {
    now: Number.isFinite(startedMs) ? startedMs : ctx.nowMs(),
    randomSeed: seedBase,
    ...(limits === undefined ? {} : { limits }),
  };
}

function failed(
  ctx: AttemptContext,
  code: WorkflowRunErrorCode,
  message: string,
  details?: unknown,
): AttemptOutcome {
  return {
    kind: 'failed',
    error: {
      code,
      message,
      nodeId: ctx.node.id,
      pathKey: ctx.pathKey,
      ...(details === undefined ? {} : { details }),
    },
    failureKind: 'failed',
  };
}

function errorToRunError(
  error: WorkflowSemanticError,
  nodeId?: string,
  pathKey?: string,
): WorkflowRunError {
  return {
    code: error.code,
    message: error.message,
    ...(error.nodeId === undefined && nodeId === undefined
      ? {}
      : { nodeId: error.nodeId ?? nodeId }),
    ...(error.pathKey === undefined && pathKey === undefined
      ? {}
      : { pathKey: error.pathKey ?? pathKey }),
    ...(error.details === undefined ? {} : { details: error.details }),
  };
}

function formatErrors(
  errors: ReadonlyArray<{ path: Array<string | number>; message: string }>,
): string {
  return errors.map((entry) => `${entry.path.join('.') || '$'}: ${entry.message}`).join('; ');
}
