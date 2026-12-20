import type {
  WorkflowForeachNode,
  WorkflowWorktreeResult,
} from '@harnesys/contracts';
import {
  collectForeachResults,
  deriveExpressionContext,
  foreachItemPathKey,
  resolveForeachPlan,
  type CompiledWorkflowGraph,
  type CompiledWorkflowNode,
  type ForeachItem,
  type WorkflowExpressionContext,
  type WorkflowExpressionPort,
  type WorkflowItemResult,
} from 'harnesys';
import type { WorkflowRunCanceller } from '../control/workflow-run-canceller.ts';
import type { WorkflowWorkspaceResolverPort } from '../../../domain/workflow/run/workflow-workspace.port.ts';
import { attachItemWorktree } from './workflow-workspace.context.ts';
import { foreachItemCacheKey } from './workflow-container-plan.ts';
import {
  cancelActiveUnderPrefix,
  prepareContainer,
  preparedContainerResult,
  succeedContainer,
} from './workflow-container.shared.ts';
import {
  cancelSiblings,
  cancelledError,
  emitProgress,
  failContainerWithError,
  initialItemOutcome,
  internalError,
  semanticErrorToRunError,
} from './workflow-container.results.ts';
import { ensureItemWorktree, restoreItemWorktree } from './workflow-container.worktrees.ts';
import type { GraphResult, RunGraphInput } from './workflow-graph.types.ts';
import { orderItemsForPromptCache } from './workflow-fanout.scheduler.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';

export interface ContainerRunDeps {
  expressions: WorkflowExpressionPort;
  canceller?: WorkflowRunCanceller;
  workspaces?: WorkflowWorkspaceResolverPort;
}

export interface ForeachRunInput {
  session: WorkflowExecutionSession;
  node: WorkflowForeachNode;
  compiledNode: CompiledWorkflowNode;
  parentGraph: CompiledWorkflowGraph;
  scopePrefix: string;
  pathKey: string;
  expressionContext: WorkflowExpressionContext;
  deps: ContainerRunDeps;
  runGraph: (input: RunGraphInput) => Promise<GraphResult>;
}

function expressionOptions(session: WorkflowExecutionSession, pathKey: string) {
  const startedMs = Date.parse(session.run.startedAt ?? session.run.createdAt);
  return {
    now: Number.isFinite(startedMs) ? startedMs : session.nowMs(),
    randomSeed: `${session.run.id}:${pathKey}:0`,
  };
}

export async function runForeachContainer(input: ForeachRunInput): Promise<GraphResult> {
  const { session, node, compiledNode, parentGraph, scopePrefix, pathKey, expressionContext, deps, runGraph } = input;
  const prepared = await prepareContainer({
    session,
    node,
    pathKey,
    parentGraph,
    expressionContext,
  });
  if (prepared.kind !== 'run') {
    return preparedContainerResult(prepared);
  }
  if (compiledNode.body === undefined) {
    return await failContainerWithError({
      session,
      node,
      pathKey,
      parentGraph,
      error: internalError(node.id, pathKey, 'foreach body graph is missing'),
    });
  }
  const bodyGraph = compiledNode.body;
  let plan;
  try {
    plan = await resolveForeachPlan(node, deps.expressions, expressionContext, {
      limits: { agentConcurrencyDefault: session.settings.workflowAgentConcurrency },
      expression: expressionOptions(session, pathKey),
    });
  } catch (error) {
    return await failContainerWithError({
      session,
      node,
      pathKey,
      parentGraph,
      error: semanticErrorToRunError(error, node.id, pathKey),
    });
  }
  if (plan.items.length === 0) {
    return await succeedContainer(session, node, pathKey, []);
  }
  const values = plan.items.map((entry) => entry.value);
  const contextFor = (item: ForeachItem): WorkflowExpressionContext =>
    deriveExpressionContext(expressionContext, {
      item: item.value,
      index: item.index,
      items: values,
    });
  const bodyNodes = Object.values(bodyGraph.nodes).map((entry) => entry.node);
  const ordered = orderItemsForPromptCache(plan.items, (item) =>
    foreachItemCacheKey(bodyNodes, contextFor(item)),
  );
  const itemPrefix = (item: ForeachItem): string =>
    foreachItemPathKey(scopePrefix, node, item.index);
  const itemWorkspace =
    node.workspace?.kind === 'worktree-per-item' ? node.workspace : undefined;
  const worktreePolicy = node.worktreePolicy ?? 'keep';
  const results = new Map<number, WorkflowItemResult>();
  const worktrees = new Map<number, WorkflowWorktreeResult>();
  const active = new Set<number>();
  for (const item of plan.items) {
    const prefix = itemPrefix(item);
    const outcome = initialItemOutcome(session, prefix, item);
    if (outcome.kind === 'result') {
      results.set(item.index, outcome.result);
      if (itemWorkspace !== undefined && deps.workspaces !== undefined) {
        const restored = await restoreItemWorktree({
          session,
          workspaces: deps.workspaces,
          prefix,
          policy: worktreePolicy,
        });
        if (restored !== undefined) {
          worktrees.set(item.index, restored);
        }
      }
    } else if (outcome.kind === 'active') {
      active.add(item.index);
    }
  }
  for (const item of ordered) {
    if (results.has(item.index)) {
      continue;
    }
    const prefix = itemPrefix(item);
    const isActive = active.has(item.index);
    if (!isActive && active.size >= plan.concurrency) {
      continue;
    }
    if (itemWorkspace !== undefined && deps.workspaces !== undefined) {
      const ensured = await ensureItemWorktree({
        session,
        workspaces: deps.workspaces,
        node,
        pathKey: prefix,
        workspace: itemWorkspace,
        policy: worktreePolicy,
        item,
      });
      if (ensured.kind === 'pending') {
        continue;
      }
      if (ensured.kind === 'failed') {
        results.set(item.index, {
          index: item.index,
          key: item.key,
          ok: false,
          error: ensured.error,
        });
        await emitProgress(input, item, prefix, results.size, plan.items.length, 'failed');
        if (node.errorMode === 'fail-fast') {
          await cancelSiblings(input, ordered, item.index, prefix);
          return await failContainerWithError({
            session,
            node,
            pathKey,
            parentGraph,
            error: ensured.error,
          });
        }
        continue;
      }
      worktrees.set(item.index, ensured.result);
      session.setItemWorktree(prefix, ensured.result);
    }
    if (!isActive) {
      active.add(item.index);
    }
    const result = await runGraph({
      session,
      graph: bodyGraph,
      scopePrefix: prefix,
      expressionContext: contextFor(item),
    });
    if (result.kind === 'blocked') {
      return result;
    }
    if (result.kind === 'pending') {
      continue;
    }
    active.delete(item.index);
    if (result.kind === 'ok') {
      const itemWorktree = worktrees.get(item.index);
      results.set(item.index, {
        index: item.index,
        key: item.key,
        ok: true,
        output:
          itemWorktree === undefined
            ? result.output
            : attachItemWorktree(result.output, itemWorktree),
      });
      await emitProgress(input, item, prefix, results.size, plan.items.length, 'ok');
      continue;
    }
    const error =
      result.kind === 'failed' || result.kind === 'indeterminate'
        ? result.error
        : result.error ?? cancelledError(node.id, prefix);
    results.set(item.index, { index: item.index, key: item.key, ok: false, error });
    await emitProgress(input, item, prefix, results.size, plan.items.length, 'failed');
    if (node.errorMode === 'fail-fast') {
      await cancelSiblings(input, ordered, item.index, prefix);
      return await failContainerWithError({ session, node, pathKey, parentGraph, error });
    }
  }
  if (results.size < plan.items.length) {
    return { kind: 'pending' };
  }
  let collected = collectForeachResults(
    node.errorMode,
    plan.items.map((item) => results.get(item.index) as WorkflowItemResult),
  );
  if (!collected.ok) {
    await cancelActiveUnderPrefix({
      session,
      prefix: pathKey,
      reason: 'foreach failed',
      ...(deps.canceller === undefined ? {} : { canceller: deps.canceller }),
    });
    return await failContainerWithError({
      session,
      node,
      pathKey,
      parentGraph,
      error: collected.error ?? internalError(node.id, pathKey, 'foreach failed'),
    });
  }
  if (
    itemWorkspace !== undefined &&
    deps.workspaces !== undefined &&
    worktreePolicy === 'cleanup-on-success'
  ) {
    for (const item of plan.items) {
      const worktree = worktrees.get(item.index);
      if (worktree === undefined) {
        continue;
      }
      const itemResult = results.get(item.index);
      const cleaned = await deps.workspaces.cleanupItemWorktree({
        orgId: session.run.orgId,
        result: worktree,
        policy: worktreePolicy,
        success: itemResult?.ok === true,
      });
      worktrees.set(item.index, cleaned);
      session.setItemWorktree(itemPrefix(item), cleaned);
      if (itemResult !== undefined && itemResult.ok) {
        results.set(item.index, {
          ...itemResult,
          output: attachItemWorktree(itemResult.output, cleaned),
        });
      }
    }
    collected = collectForeachResults(
      node.errorMode,
      plan.items.map((item) => results.get(item.index) as WorkflowItemResult),
    );
  }
  return await succeedContainer(session, node, pathKey, collected.output);
}
