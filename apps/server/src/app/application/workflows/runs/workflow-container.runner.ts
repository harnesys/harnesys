import type { WorkflowForeachNode, WorkflowRunError } from '@harnesys/contracts';
import {
  type CompiledWorkflowGraph,
  type CompiledWorkflowNode,
  deriveExpressionContext,
  type ForeachItem,
  foreachItemPathKey,
  type WorkflowExpressionContext,
  type WorkflowExpressionPort,
} from 'harnesys';
import type { WorkflowWorkspaceResolverPort } from '../../../domain/workflow/run/workflow-workspace.port.ts';
import type { WorkflowRunCanceller } from '../control/workflow-run-canceller.ts';
import { cancelActiveUnderPrefix } from './workflow-container.cancel.ts';
import {
  cleanupForeachOnSuccess,
  collectedForeachResults,
  initializeForeachState,
  partialForeachOutput,
  planForForeach,
} from './workflow-container.foreach.ts';
import { runForeachItemPass } from './workflow-container.foreach-items.ts';
import { failContainerWithError, internalError } from './workflow-container.results.ts';
import {
  prepareContainer,
  preparedContainerResult,
  succeedContainer,
} from './workflow-container.shared.ts';
import { foreachItemCacheKey } from './workflow-container-plan.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';
import { orderItemsForPromptCache } from './workflow-fanout.scheduler.ts';
import type { GraphResult, RunGraphInput } from './workflow-graph.types.ts';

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

async function failForeachCollection(input: {
  run: ForeachRunInput;
  error: WorkflowRunError | undefined;
  output?: unknown;
}): Promise<GraphResult> {
  const { run, error, output } = input;
  await cancelActiveUnderPrefix({
    session: run.session,
    prefix: run.pathKey,
    reason: 'foreach failed',
    ...(run.deps.canceller === undefined ? {} : { canceller: run.deps.canceller }),
  });
  return await failContainerWithError({
    session: run.session,
    node: run.node,
    pathKey: run.pathKey,
    parentGraph: run.parentGraph,
    error: error ?? internalError(run.node.id, run.pathKey, 'foreach failed'),
    ...(output === undefined ? {} : { output }),
  });
}

export async function runForeachContainer(input: ForeachRunInput): Promise<GraphResult> {
  const {
    session,
    node,
    compiledNode,
    parentGraph,
    scopePrefix,
    pathKey,
    expressionContext,
    deps,
  } = input;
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
  const planResult = await planForForeach({
    session,
    node,
    pathKey,
    expressionContext,
    expressions: deps.expressions,
    parentGraph,
  });
  if (!planResult.ok) {
    return planResult.result;
  }
  const plan = planResult.plan;
  if (plan.items.length === 0) {
    const emptyOutput = node.errorMode === 'collect-errors' ? { values: [], errors: [] } : [];
    return await succeedContainer(session, node, pathKey, emptyOutput);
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
  const itemWorkspace = node.workspace?.kind === 'worktree-per-item' ? node.workspace : undefined;
  const worktreePolicy = node.worktreePolicy ?? 'keep';
  const state = await initializeForeachState({
    session,
    workspaces: deps.workspaces,
    plan,
    itemPrefix,
    itemWorkspace,
    worktreePolicy,
  });
  const itemPassResult = await runForeachItemPass({
    input,
    plan,
    ordered,
    state,
    bodyGraph,
    itemPrefix,
    contextFor,
    itemWorkspace,
    worktreePolicy,
  });
  if (itemPassResult !== undefined) {
    return itemPassResult;
  }
  if (state.results.size < plan.items.length) {
    return { kind: 'pending' };
  }
  let collected = collectedForeachResults(node, plan, state);
  if (!collected.ok) {
    return await failForeachCollection({
      run: input,
      error: collected.error,
      output: partialForeachOutput(plan, state),
    });
  }
  const cleaned = await cleanupForeachOnSuccess({
    session,
    plan,
    state,
    itemPrefix,
    itemWorkspace,
    workspaces: deps.workspaces,
    worktreePolicy,
  });
  if (cleaned) {
    collected = collectedForeachResults(node, plan, state);
  }
  return await succeedContainer(session, node, pathKey, collected.output);
}
