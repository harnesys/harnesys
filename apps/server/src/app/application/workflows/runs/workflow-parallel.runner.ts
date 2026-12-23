import type { WorkflowParallelNode, WorkflowRunError } from '@harnesys/contracts';
import {
  type CompiledWorkflowBranch,
  type CompiledWorkflowGraph,
  type CompiledWorkflowNode,
  collectParallelResults,
  parallelBranchPathKey,
  type WorkflowBranchResult,
  type WorkflowExpressionContext,
} from 'harnesys';
import { cancelActiveUnderPrefix } from './workflow-container.cancel.ts';
import type { ContainerRunDeps } from './workflow-container.runner.ts';
import {
  failContainer,
  prepareContainer,
  preparedContainerResult,
  succeedContainer,
} from './workflow-container.shared.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';
import type { GraphResult, RunGraphInput } from './workflow-graph.types.ts';
import { directScopeFailureOf, scopeOutcomeOf } from './workflow-scope-outcome.ts';

export interface ParallelRunInput {
  session: WorkflowExecutionSession;
  node: WorkflowParallelNode;
  compiledNode: CompiledWorkflowNode;
  parentGraph: CompiledWorkflowGraph;
  scopePrefix: string;
  pathKey: string;
  expressionContext: WorkflowExpressionContext;
  deps: ContainerRunDeps;
  runGraph: (input: RunGraphInput) => Promise<GraphResult>;
}

type BranchProcessing =
  | { kind: 'done' }
  | { kind: 'pending' }
  | { kind: 'blocked'; result: GraphResult }
  | { kind: 'failed'; branchId: string; error: WorkflowRunError };

interface ParallelRunState {
  input: ParallelRunInput;
  branches: readonly CompiledWorkflowBranch[];
  results: Map<string, WorkflowBranchResult>;
  failFastCancel: { branchId: string; promise: Promise<void> } | undefined;
}

export async function runParallelContainer(input: ParallelRunInput): Promise<GraphResult> {
  const { session, node, compiledNode, parentGraph, pathKey, expressionContext } = input;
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
  const branches = compiledNode.branches ?? [];
  const state: ParallelRunState = {
    input,
    branches,
    results: new Map<string, WorkflowBranchResult>(),
    failFastCancel: undefined,
  };
  const outcomes = await Promise.all(branches.map((branch) => processBranch(state, branch)));
  const blocked = outcomes.find(
    (outcome): outcome is Extract<BranchProcessing, { kind: 'blocked' }> =>
      outcome.kind === 'blocked',
  );
  if (blocked !== undefined) {
    return blocked.result;
  }
  const failed = outcomes.find(
    (outcome): outcome is Extract<BranchProcessing, { kind: 'failed' }> =>
      outcome.kind === 'failed',
  );
  if (failed !== undefined && node.errorMode === 'fail-fast') {
    await cancelParallelBranches(state, failed.branchId);
    return await failContainer({
      session,
      node,
      pathKey,
      parentGraph,
      error: failed.error,
      output: partialParallelOutput(state, failed.branchId),
    });
  }
  if (outcomes.some((outcome) => outcome.kind === 'pending')) {
    return { kind: 'pending' };
  }
  return await collectAndSucceed(state);
}

async function processBranch(
  state: ParallelRunState,
  branch: CompiledWorkflowBranch,
): Promise<BranchProcessing> {
  const { input } = state;
  const { session, node, scopePrefix, expressionContext, runGraph } = input;
  const prefix = parallelBranchPathKey(scopePrefix, node, branch.id);
  const existing = branchOutcome(session, prefix, branch.id);
  if (existing.kind === 'result') {
    if (existing.result.ok) {
      state.results.set(branch.id, existing.result);
      return { kind: 'done' };
    }
    const error = existing.result.error ?? internalError(node.id, prefix, 'branch failed');
    return await failedBranchProcessing(state, branch, error);
  }
  const result = await runGraph({
    session,
    graph: branch.graph,
    scopePrefix: prefix,
    expressionContext,
  });
  if (result.kind === 'blocked') {
    return { kind: 'blocked', result };
  }
  if (result.kind === 'pending') {
    return { kind: 'pending' };
  }
  if (result.kind === 'ok') {
    return await okBranchProcessing(state, branch, prefix, result.output);
  }
  const error =
    result.kind === 'failed' || result.kind === 'indeterminate'
      ? result.error
      : (result.error ?? cancelledError(node.id, prefix));
  return await failedBranchProcessing(state, branch, error);
}

async function okBranchProcessing(
  state: ParallelRunState,
  branch: CompiledWorkflowBranch,
  prefix: string,
  output: unknown,
): Promise<BranchProcessing> {
  const handledFailure = directScopeFailureOf(state.input.session, prefix);
  if (handledFailure !== undefined) {
    return await failedBranchProcessing(state, branch, handledFailure);
  }
  state.results.set(branch.id, { branchId: branch.id, ok: true, output });
  return { kind: 'done' };
}

async function failedBranchProcessing(
  state: ParallelRunState,
  branch: CompiledWorkflowBranch,
  error: WorkflowRunError,
): Promise<BranchProcessing> {
  state.results.set(branch.id, { branchId: branch.id, ok: false, error });
  if (state.input.node.errorMode !== 'fail-fast') {
    return { kind: 'done' };
  }
  await triggerFailFastCancellation(state, branch.id);
  return { kind: 'failed', branchId: branch.id, error };
}

async function triggerFailFastCancellation(
  state: ParallelRunState,
  branchId: string,
): Promise<void> {
  if (state.failFastCancel === undefined) {
    state.failFastCancel = {
      branchId,
      promise: cancelParallelBranches(state, branchId),
    };
  }
  await state.failFastCancel.promise;
}

async function cancelParallelBranches(
  state: ParallelRunState,
  failedBranchId: string,
): Promise<void> {
  const { input, branches } = state;
  const { session, node, scopePrefix, deps } = input;
  for (const branch of branches) {
    if (branch.id === failedBranchId) {
      continue;
    }
    await cancelActiveUnderPrefix({
      session,
      prefix: parallelBranchPathKey(scopePrefix, node, branch.id),
      reason: 'parallel fail-fast',
      ...(deps.canceller === undefined ? {} : { canceller: deps.canceller }),
    });
  }
}

function partialParallelOutput(
  state: ParallelRunState,
  failedBranchId: string,
): {
  values: Record<string, unknown>;
  errors: Array<{ branchId: string; error: WorkflowRunError }>;
} {
  const values: Record<string, unknown> = {};
  const errors: Array<{ branchId: string; error: WorkflowRunError }> = [];
  for (const branch of state.branches) {
    const result = state.results.get(branch.id);
    values[branch.id] = result?.ok === true ? result.output : null;
    if (result === undefined || result.ok) {
      continue;
    }
    const error =
      result.error ?? internalError(state.input.node.id, state.input.pathKey, 'branch failed');
    if (error.code === 'cancelled' && branch.id !== failedBranchId) {
      continue;
    }
    errors.push({ branchId: branch.id, error });
  }
  return { values, errors };
}

async function collectAndSucceed(state: ParallelRunState): Promise<GraphResult> {
  const { input, branches, results } = state;
  const { session, node, pathKey, parentGraph } = input;
  const collected = collectParallelResults(
    node.errorMode,
    branches.map((branch) => branch.id),
    branches.map((branch) => results.get(branch.id) as WorkflowBranchResult),
  );
  if (!collected.ok) {
    return await failContainer({
      session,
      node,
      pathKey,
      parentGraph,
      error: collected.error ?? internalError(node.id, pathKey, 'parallel failed'),
      output: partialParallelOutput(state, collected.failedBranchId ?? ''),
    });
  }
  return await succeedContainer(session, node, pathKey, collected.output);
}

function branchOutcome(
  session: WorkflowExecutionSession,
  prefix: string,
  branchId: string,
): { kind: 'result'; result: WorkflowBranchResult } | { kind: 'run' } {
  const outcome = scopeOutcomeOf(session, prefix);
  if (outcome.status === 'ok') {
    const handledFailure = directScopeFailureOf(session, prefix);
    if (handledFailure !== undefined) {
      return { kind: 'result', result: { branchId, ok: false, error: handledFailure } };
    }
    return { kind: 'result', result: { branchId, ok: true, output: outcome.output } };
  }
  if (outcome.status === 'failed' || outcome.status === 'indeterminate') {
    return { kind: 'result', result: { branchId, ok: false, error: outcome.error } };
  }
  if (outcome.status === 'cancelled') {
    return {
      kind: 'result',
      result: {
        branchId,
        ok: false,
        error: outcome.error ?? {
          code: 'cancelled',
          message: `parallel branch ${branchId} cancelled`,
        },
      },
    };
  }
  return { kind: 'run' };
}

function internalError(nodeId: string, pathKey: string, message: string): WorkflowRunError {
  return { code: 'internal_error', message, nodeId, pathKey };
}

function cancelledError(nodeId: string, pathKey: string): WorkflowRunError {
  return { code: 'cancelled', message: 'parallel branch was cancelled', nodeId, pathKey };
}
