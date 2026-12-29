import type { WorkflowHandle, WorkflowNode, WorkflowRunError } from '@harnesys/contracts';
import {
  type CompiledWorkflowNode,
  stopReasonForErrorCode,
  type WorkflowExpressionContext,
} from 'harnesys';
import type { GraphResult, RunGraphInput } from './workflow-graph.types.ts';
import type { WorkflowNodeExecutor } from './workflow-node-executor.ts';

export type TraversalStep =
  | { kind: 'move'; nodeId: string; lastOutput: unknown }
  | { kind: 'return'; result: GraphResult };

export async function runLeafTransition(input: {
  run: RunGraphInput;
  compiled: CompiledWorkflowNode;
  node: WorkflowNode;
  currentContext: WorkflowExpressionContext;
  pathKey: string;
  previousLastOutput: unknown;
  nodeExecutor: WorkflowNodeExecutor;
}): Promise<TraversalStep> {
  const { run, compiled, node, currentContext, pathKey, previousLastOutput, nodeExecutor } = input;
  const leaf = await nodeExecutor.runLeaf({
    session: run.session,
    graph: run.graph,
    node,
    pathKey,
    scopePrefix: run.scopePrefix,
    expressionContext: currentContext,
  });
  if (leaf.kind === 'pending') {
    return { kind: 'return', result: { kind: 'pending' } };
  }
  if (leaf.kind === 'blocked') {
    return { kind: 'return', result: leaf };
  }
  const stopAdvancing =
    run.session.run.status === 'paused' || run.session.run.stopReason === 'user-stop';
  if (leaf.kind === 'skipped') {
    if (stopAdvancing) {
      return { kind: 'return', result: { kind: 'pending' } };
    }
    return handleTransition(compiled, 'out', leaf.output ?? null);
  }
  if (leaf.kind === 'ok') {
    if (stopAdvancing) {
      return { kind: 'return', result: { kind: 'pending' } };
    }
    return handleTransition(compiled, branchHandleOf(node, leaf.output), leaf.output);
  }
  if (leaf.kind === 'failed') {
    return failedLeafTransition(compiled, node, leaf, previousLastOutput);
  }
  if (leaf.kind === 'cancelled') {
    return {
      kind: 'return',
      result: {
        kind: 'cancelled',
        ...(leaf.error === undefined ? {} : { error: leaf.error }),
      },
    };
  }
  return { kind: 'return', result: { kind: 'indeterminate', error: leaf.error } };
}

export function handleTransition(
  compiled: CompiledWorkflowNode,
  handle: string,
  lastOutput: unknown,
  resultHandle?: WorkflowHandle,
): TraversalStep {
  const next = compiled.route[handle];
  if (next === undefined) {
    return {
      kind: 'return',
      result: {
        kind: 'ok',
        output: lastOutput,
        ...(resultHandle === undefined ? {} : { handle: resultHandle }),
      },
    };
  }
  return { kind: 'move', nodeId: next, lastOutput };
}

function failedLeafTransition(
  compiled: CompiledWorkflowNode,
  node: WorkflowNode,
  leaf: { error: WorkflowRunError; handle: 'error' | 'fail' },
  previousLastOutput: unknown,
): TraversalStep {
  if (leaf.handle === 'error') {
    const next = compiled.route.error;
    if (next !== undefined && node.onError !== 'fail') {
      return { kind: 'move', nodeId: next, lastOutput: previousLastOutput };
    }
  }
  return {
    kind: 'return',
    result: {
      kind: 'failed',
      error: leaf.error,
      handle: 'fail',
      stopReason: stopReasonForErrorCode(leaf.error.code),
      cancelRun: shouldCancelRun(node, leaf.error),
    },
  };
}

function branchHandleOf(node: WorkflowNode, output: unknown): string {
  if (
    node.type === 'branch' &&
    output !== null &&
    typeof output === 'object' &&
    typeof (output as { handle?: unknown }).handle === 'string'
  ) {
    return (output as { handle: string }).handle;
  }
  return 'out';
}

function shouldCancelRun(node: WorkflowNode, error: WorkflowRunError): boolean {
  return node.type === 'human' && error.code === 'human_timeout' && node.onTimeout === 'cancel';
}
