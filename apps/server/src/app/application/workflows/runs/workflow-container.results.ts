import type { WorkflowForeachNode, WorkflowRunError } from '@harnesys/contracts';
import {
  type CompiledWorkflowGraph,
  type ForeachItem,
  foreachItemPathKey,
  type WorkflowItemResult,
  WorkflowSemanticError,
} from 'harnesys';
import { cancelActiveUnderPrefix } from './workflow-container.cancel.ts';
import type { ForeachRunInput } from './workflow-container.runner.ts';
import { failContainer } from './workflow-container.shared.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';
import type { GraphResult } from './workflow-graph.types.ts';
import { directScopeFailureOf, scopeOutcomeOf } from './workflow-scope-outcome.ts';

export function initialItemOutcome(
  session: WorkflowExecutionSession,
  prefix: string,
  item: ForeachItem,
): { kind: 'result'; result: WorkflowItemResult } | { kind: 'active' } | { kind: 'new' } {
  const outcome = scopeOutcomeOf(session, prefix);
  if (outcome.status === 'ok') {
    const handledFailure = directScopeFailureOf(session, prefix);
    if (handledFailure !== undefined) {
      return {
        kind: 'result',
        result: { index: item.index, key: item.key, ok: false, error: handledFailure },
      };
    }
    return {
      kind: 'result',
      result: { index: item.index, key: item.key, ok: true, output: outcome.output },
    };
  }
  if (outcome.status === 'failed' || outcome.status === 'indeterminate') {
    return {
      kind: 'result',
      result: { index: item.index, key: item.key, ok: false, error: outcome.error },
    };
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

export async function emitProgress(progress: {
  input: ForeachRunInput;
  item: ForeachItem;
  prefix: string;
  done: number;
  total: number;
  status: 'ok' | 'failed';
}): Promise<void> {
  const { input, item, prefix, done, total, status } = progress;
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

export async function cancelSiblings(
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

export async function failContainerWithError(input: {
  session: WorkflowExecutionSession;
  node: WorkflowForeachNode;
  pathKey: string;
  parentGraph: CompiledWorkflowGraph;
  error: WorkflowRunError;
  output?: unknown;
}): Promise<GraphResult> {
  return await failContainer({
    session: input.session,
    node: input.node,
    pathKey: input.pathKey,
    parentGraph: input.parentGraph,
    error: input.error,
    ...(input.output === undefined ? {} : { output: input.output }),
  });
}

export function semanticErrorToRunError(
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

export function internalError(nodeId: string, pathKey: string, message: string): WorkflowRunError {
  return { code: 'internal_error', message, nodeId, pathKey };
}

export function cancelledError(nodeId: string, pathKey: string): WorkflowRunError {
  return { code: 'cancelled', message: 'container branch was cancelled', nodeId, pathKey };
}
