import type {
  WorkflowParallelNode,
  WorkflowRunError,
} from '@harnesys/contracts';
import {
  collectParallelResults,
  parallelBranchPathKey,
  type CompiledWorkflowGraph,
  type CompiledWorkflowNode,
  type WorkflowBranchResult,
  type WorkflowExpressionContext,
} from 'harnesys';
import {
  cancelActiveUnderPrefix,
  failContainer,
  prepareContainer,
  preparedContainerResult,
  succeedContainer,
} from './workflow-container.shared.ts';
import type { ContainerRunDeps } from './workflow-container.runner.ts';
import type { GraphResult, RunGraphInput } from './workflow-graph.types.ts';
import { scopeOutcomeOf } from './workflow-scope-outcome.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';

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

export async function runParallelContainer(input: ParallelRunInput): Promise<GraphResult> {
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
  const branches = compiledNode.branches ?? [];
  const results = new Map<string, WorkflowBranchResult>();
  let pending = false;
  const failFast = async (failedBranchId: string, error: WorkflowRunError): Promise<GraphResult> => {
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
    return await failContainer({
      session,
      node,
      pathKey,
      parentGraph,
      error,
    });
  };
  for (const branch of branches) {
    const prefix = parallelBranchPathKey(scopePrefix, node, branch.id);
    const existing = branchOutcome(session, prefix, branch.id);
    if (existing.kind === 'result') {
      results.set(branch.id, existing.result);
      if (!existing.result.ok && node.errorMode === 'fail-fast') {
        return await failFast(
          branch.id,
          existing.result.error ?? internalError(node.id, prefix, 'branch failed'),
        );
      }
      continue;
    }
    const result = await runGraph({
      session,
      graph: branch.graph,
      scopePrefix: prefix,
      expressionContext,
    });
    if (result.kind === 'blocked') {
      return result;
    }
    if (result.kind === 'pending') {
      pending = true;
      continue;
    }
    if (result.kind === 'ok') {
      results.set(branch.id, { branchId: branch.id, ok: true, output: result.output });
      continue;
    }
    const error =
      result.kind === 'failed' || result.kind === 'indeterminate'
        ? result.error
        : result.error ?? cancelledError(node.id, prefix);
    results.set(branch.id, { branchId: branch.id, ok: false, error });
    if (node.errorMode === 'fail-fast') {
      return await failFast(branch.id, error);
    }
  }
  if (pending) {
    return { kind: 'pending' };
  }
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
        error: outcome.error ?? { code: 'cancelled', message: `parallel branch ${branchId} cancelled` },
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
