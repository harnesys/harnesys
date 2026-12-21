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
  validateJsonSchemaValue,
  type WorkflowExpressionPort,
  WorkflowSemanticError,
} from 'harnesys';
import type { AttemptContext, AttemptOutcome } from './workflow-node-context.ts';

export interface TransformHandlerDeps {
  expressions: WorkflowExpressionPort;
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

function errorToRunError(error: WorkflowSemanticError): WorkflowRunError {
  return {
    code: error.code,
    message: error.message,
    ...(error.nodeId === undefined ? {} : { nodeId: error.nodeId }),
    ...(error.pathKey === undefined ? {} : { pathKey: error.pathKey }),
    ...(error.details === undefined ? {} : { details: error.details }),
  };
}

function formatErrors(
  errors: ReadonlyArray<{ path: Array<string | number>; message: string }>,
): string {
  return errors.map((entry) => `${entry.path.join('.') || '$'}: ${entry.message}`).join('; ');
}
