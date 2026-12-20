import type {
  WorkflowForeachNode,
  WorkflowRunError,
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
import { WorkflowSemanticError } from 'harnesys';
import type { WorkflowRunCanceller } from '../control/workflow-run-canceller.ts';
import { foreachItemCacheKey } from './workflow-container-plan.ts';
import {
  cancelActiveUnderPrefix,
  failContainer,
  prepareContainer,
  preparedContainerResult,
  succeedContainer,
} from './workflow-container.shared.ts';
import type { GraphResult, RunGraphInput } from './workflow-graph.types.ts';
import { orderItemsForPromptCache } from './workflow-fanout.scheduler.ts';
import { scopeOutcomeOf } from './workflow-scope-outcome.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';

export interface ContainerRunDeps {
  expressions: WorkflowExpressionPort;
  canceller?: WorkflowRunCanceller;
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
  const results = new Map<number, WorkflowItemResult>();
  const active = new Set<number>();
  for (const item of plan.items) {
    const outcome = initialItemOutcome(session, itemPrefix(item), item);
    if (outcome.kind === 'result') {
      results.set(item.index, outcome.result);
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
      results.set(item.index, {
        index: item.index,
        key: item.key,
        ok: true,
        output: result.output,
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
  const collected = collectForeachResults(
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
  return await succeedContainer(session, node, pathKey, collected.output);
}

function initialItemOutcome(
  session: WorkflowExecutionSession,
  prefix: string,
  item: ForeachItem,
): { kind: 'result'; result: WorkflowItemResult } | { kind: 'active' } | { kind: 'new' } {
  const outcome = scopeOutcomeOf(session, prefix);
  if (outcome.status === 'ok') {
    return { kind: 'result', result: { index: item.index, key: item.key, ok: true, output: outcome.output } };
  }
  if (outcome.status === 'failed' || outcome.status === 'indeterminate') {
    return { kind: 'result', result: { index: item.index, key: item.key, ok: false, error: outcome.error } };
  }
  if (outcome.status === 'cancelled') {
    return {
      kind: 'result',
      result: {
        index: item.index,
        key: item.key,
        ok: false,
        error: outcome.error ?? {
          code: 'cancelled',
          message: `foreach item ${item.index} was cancelled`,
        },
      },
    };
  }
  if (outcome.status === 'active') {
    return { kind: 'active' };
  }
  return { kind: 'new' };
}

async function emitProgress(
  input: ForeachRunInput,
  item: ForeachItem,
  prefix: string,
  done: number,
  total: number,
  status: 'ok' | 'failed',
): Promise<void> {
  if (!input.node.streaming) {
    return;
  }
  await input.session.record('step.waiting', {
    pathKey: input.pathKey,
    nodeId: input.node.id,
    kind: 'foreach_progress',
    done,
    total,
    itemIndex: item.index,
    itemKey: item.key,
    itemPathKey: prefix,
    status,
  });
}

async function cancelSiblings(
  input: ForeachRunInput,
  ordered: readonly ForeachItem[],
  failedIndex: number,
  failedPrefix: string,
): Promise<void> {
  for (const item of ordered) {
    if (item.index === failedIndex) {
      continue;
    }
    const prefix = foreachItemPathKey(input.scopePrefix, input.node, item.index);
    if (prefix === failedPrefix) {
      continue;
    }
    await cancelActiveUnderPrefix({
      session: input.session,
      prefix,
      reason: 'foreach fail-fast',
      ...(input.deps.canceller === undefined ? {} : { canceller: input.deps.canceller }),
    });
  }
}

async function failContainerWithError(input: {
  session: WorkflowExecutionSession;
  node: WorkflowForeachNode;
  pathKey: string;
  parentGraph: CompiledWorkflowGraph;
  error: WorkflowRunError;
}): Promise<GraphResult> {
  return await failContainer({
    session: input.session,
    node: input.node,
    pathKey: input.pathKey,
    parentGraph: input.parentGraph,
    error: input.error,
  });
}

function semanticErrorToRunError(
  error: unknown,
  nodeId: string,
  pathKey: string,
): WorkflowRunError {
  if (error instanceof WorkflowSemanticError) {
    return {
      code: error.code,
      message: error.message,
      nodeId,
      pathKey,
      ...(error.details === undefined ? {} : { details: error.details }),
    };
  }
  return {
    code: 'internal_error',
    message: error instanceof Error ? error.message : String(error),
    nodeId,
    pathKey,
  };
}

function internalError(nodeId: string, pathKey: string, message: string): WorkflowRunError {
  return { code: 'internal_error', message, nodeId, pathKey };
}

function cancelledError(nodeId: string, pathKey: string): WorkflowRunError {
  return { code: 'cancelled', message: 'container branch was cancelled', nodeId, pathKey };
}
