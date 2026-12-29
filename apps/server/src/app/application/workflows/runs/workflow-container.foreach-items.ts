import type {
  WorkflowRunError,
  WorkflowWorkspaceRef,
  WorkflowWorktreePolicy,
} from '@harnesys/contracts';
import type {
  CompiledWorkflowGraph,
  ForeachExecutionPlan,
  ForeachItem,
  WorkflowExpressionContext,
} from 'harnesys';
import { type ForeachRunState, partialForeachOutput } from './workflow-container.foreach.ts';
import {
  cancelSiblings,
  emitProgress,
  failContainerWithError,
} from './workflow-container.results.ts';
import type { ForeachRunInput } from './workflow-container.runner.ts';
import { ensureItemWorktree } from './workflow-container.worktrees.ts';
import type { GraphResult } from './workflow-graph.types.ts';
import { directScopeFailureOf } from './workflow-scope-outcome.ts';
import { attachItemWorktree } from './workflow-workspace.context.ts';

export type ForeachStepOutcome = { kind: 'continue' } | { kind: 'return'; result: GraphResult };

type NonOkForeachResult = Extract<GraphResult, { kind: 'failed' | 'indeterminate' | 'cancelled' }>;

interface ForeachItemContext {
  input: ForeachRunInput;
  plan: ForeachExecutionPlan;
  ordered: readonly ForeachItem[];
  state: ForeachRunState;
  bodyGraph: CompiledWorkflowGraph;
  item: ForeachItem;
  prefix: string;
  isActive: boolean;
  contextFor: (item: ForeachItem) => WorkflowExpressionContext;
  itemWorkspace: WorkflowWorkspaceRef | undefined;
  worktreePolicy: WorkflowWorktreePolicy;
}

export async function runForeachItemPass(input: {
  input: ForeachRunInput;
  plan: ForeachExecutionPlan;
  ordered: readonly ForeachItem[];
  state: ForeachRunState;
  bodyGraph: CompiledWorkflowGraph;
  itemPrefix: (item: ForeachItem) => string;
  contextFor: (item: ForeachItem) => WorkflowExpressionContext;
  itemWorkspace: WorkflowWorkspaceRef | undefined;
  worktreePolicy: WorkflowWorktreePolicy;
}): Promise<GraphResult | undefined> {
  for (const item of input.ordered) {
    if (input.state.results.has(item.index)) {
      continue;
    }
    const isActive = input.state.active.has(item.index);
    if (!isActive && input.state.active.size >= input.plan.concurrency) {
      continue;
    }
    const outcome = await runForeachItem({
      input: input.input,
      plan: input.plan,
      ordered: input.ordered,
      state: input.state,
      bodyGraph: input.bodyGraph,
      item,
      prefix: input.itemPrefix(item),
      isActive,
      contextFor: input.contextFor,
      itemWorkspace: input.itemWorkspace,
      worktreePolicy: input.worktreePolicy,
    });
    if (outcome.kind === 'return') {
      return outcome.result;
    }
  }
  return undefined;
}

async function runForeachItem(ctx: ForeachItemContext): Promise<ForeachStepOutcome> {
  const ensured = await ensureWorktreeForItem(ctx);
  if (ensured.kind !== 'proceed') {
    return ensured;
  }
  if (!ctx.isActive) {
    ctx.state.active.add(ctx.item.index);
  }
  const result = await ctx.input.runGraph({
    session: ctx.input.session,
    graph: ctx.bodyGraph,
    scopePrefix: ctx.prefix,
    expressionContext: ctx.contextFor(ctx.item),
  });
  if (result.kind === 'blocked') {
    return { kind: 'return', result };
  }
  if (result.kind === 'pending') {
    return { kind: 'continue' };
  }
  ctx.state.active.delete(ctx.item.index);
  if (result.kind === 'ok') {
    const handledFailure = directScopeFailureOf(ctx.input.session, ctx.prefix);
    if (handledFailure !== undefined) {
      await recordFailedForeachItem(ctx, handledFailure);
      return await failFastOutcome(ctx, handledFailure);
    }
    await recordOkForeachItem(ctx, result.output);
    return { kind: 'continue' };
  }
  const error = itemErrorOfResult(result, ctx.input.node.id, ctx.prefix);
  await recordFailedForeachItem(ctx, error);
  return await failFastOutcome(ctx, error);
}

async function ensureWorktreeForItem(
  ctx: ForeachItemContext,
): Promise<{ kind: 'proceed' } | ForeachStepOutcome> {
  const workspaces = ctx.input.deps.workspaces;
  if (ctx.itemWorkspace === undefined || workspaces === undefined) {
    return { kind: 'proceed' };
  }
  const ensured = await ensureItemWorktree({
    session: ctx.input.session,
    workspaces,
    node: ctx.input.node,
    pathKey: ctx.prefix,
    workspace: ctx.itemWorkspace,
    policy: ctx.worktreePolicy,
    item: ctx.item,
  });
  if (ensured.kind === 'pending') {
    return { kind: 'continue' };
  }
  if (ensured.kind === 'failed') {
    await recordFailedForeachItem(ctx, ensured.error);
    return await failFastOutcome(ctx, ensured.error);
  }
  ctx.state.worktrees.set(ctx.item.index, ensured.result);
  ctx.input.session.setItemWorktree(ctx.prefix, ensured.result);
  return { kind: 'proceed' };
}

function itemErrorOfResult(result: NonOkForeachResult, nodeId: string, prefix: string) {
  if (result.kind === 'failed' || result.kind === 'indeterminate') {
    return result.error;
  }
  return (
    result.error ?? {
      code: 'cancelled' as const,
      message: 'container branch was cancelled',
      nodeId,
      pathKey: prefix,
    }
  );
}

async function recordOkForeachItem(ctx: ForeachItemContext, output: unknown): Promise<void> {
  const itemWorktree = ctx.state.worktrees.get(ctx.item.index);
  const itemOutput = itemWorktree === undefined ? output : attachItemWorktree(output, itemWorktree);
  ctx.state.results.set(ctx.item.index, {
    index: ctx.item.index,
    key: ctx.item.key,
    ok: true,
    output: itemOutput,
  });
  await emitProgress({
    input: ctx.input,
    item: ctx.item,
    prefix: ctx.prefix,
    done: ctx.state.results.size,
    total: ctx.plan.items.length,
    status: 'ok',
  });
}

async function recordFailedForeachItem(
  ctx: ForeachItemContext,
  error: WorkflowRunError,
): Promise<void> {
  ctx.state.results.set(ctx.item.index, {
    index: ctx.item.index,
    key: ctx.item.key,
    ok: false,
    error,
  });
  await emitProgress({
    input: ctx.input,
    item: ctx.item,
    prefix: ctx.prefix,
    done: ctx.state.results.size,
    total: ctx.plan.items.length,
    status: 'failed',
  });
}

async function failFastOutcome(
  ctx: ForeachItemContext,
  error: WorkflowRunError,
): Promise<ForeachStepOutcome> {
  if (ctx.input.node.errorMode !== 'fail-fast') {
    return { kind: 'continue' };
  }
  await cancelSiblings(ctx.input, ctx.ordered, ctx.item.index, ctx.prefix);
  return {
    kind: 'return',
    result: await failContainerWithError({
      session: ctx.input.session,
      node: ctx.input.node,
      pathKey: ctx.input.pathKey,
      parentGraph: ctx.input.parentGraph,
      error,
      output: partialForeachOutput(ctx.plan, ctx.state),
    }),
  };
}
