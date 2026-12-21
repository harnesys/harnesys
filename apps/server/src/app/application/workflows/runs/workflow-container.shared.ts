import type { WorkflowHandle, WorkflowNode, WorkflowRunError } from '@harnesys/contracts';
import {
  type CompiledWorkflowGraph,
  stopReasonForErrorCode,
  type WorkflowExpressionContext,
} from 'harnesys';
import type { WorkflowStepRecord } from '../../../domain/workflow/run/workflow-run.ts';
import type { WorkflowRunCanceller } from '../control/workflow-run-canceller.ts';
import { containerInputHash } from './workflow-container-plan.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';
import type { GraphResult } from './workflow-graph.types.ts';

export function containerHandleOf(node: WorkflowNode, output: unknown): WorkflowHandle {
  if (node.type === 'foreach') {
    if (Array.isArray(output) && output.length === 0) {
      return 'empty';
    }
    if (
      output !== null &&
      typeof output === 'object' &&
      Array.isArray((output as { values?: unknown }).values) &&
      (output as { values: unknown[] }).values.length === 0
    ) {
      return 'empty';
    }
    return 'done';
  }
  if (node.type === 'loop') {
    return output !== null &&
      typeof output === 'object' &&
      (output as { exhausted?: unknown }).exhausted === true
      ? 'exhausted'
      : 'done';
  }
  return 'done';
}

export async function ensureContainerRunStarted(session: WorkflowExecutionSession): Promise<void> {
  if (session.run.startedAt === null) {
    const nowIso = session.nowIso();
    await session.updateRun({ status: 'running', startedAt: nowIso, waitingReason: null });
    await session.record('run.started', { startedAt: nowIso });
    session.emitRun('started');
    return;
  }
  if (session.run.status !== 'running' && session.run.status !== 'paused') {
    await session.updateRun({ status: 'running', waitingReason: null });
    session.emitRun('updated');
  }
}

export type PreparedContainer =
  | { kind: 'reuse'; output: unknown; handle: WorkflowHandle }
  | { kind: 'failed'; error: WorkflowRunError; handle: 'error' | 'fail' }
  | { kind: 'indeterminate'; error: WorkflowRunError }
  | { kind: 'cancelled'; error?: WorkflowRunError }
  | { kind: 'run'; step: WorkflowStepRecord };

export function preparedContainerResult(
  prepared: Exclude<PreparedContainer, { kind: 'run' }>,
): GraphResult {
  if (prepared.kind === 'reuse') {
    return { kind: 'ok', output: prepared.output, handle: prepared.handle };
  }
  if (prepared.kind === 'failed') {
    return {
      kind: 'failed',
      error: prepared.error,
      handle: prepared.handle,
      stopReason: stopReasonForErrorCode(prepared.error.code),
    };
  }
  if (prepared.kind === 'indeterminate') {
    return { kind: 'indeterminate', error: prepared.error };
  }
  return {
    kind: 'cancelled',
    ...(prepared.error === undefined ? {} : { error: prepared.error }),
  };
}

function existingContainerResult(input: {
  existing: WorkflowStepRecord | undefined;
  pathKey: string;
  inputHash: string;
  node: WorkflowNode;
  parentGraph: CompiledWorkflowGraph;
}): Exclude<PreparedContainer, { kind: 'run' }> | undefined {
  const { existing, pathKey, inputHash, node, parentGraph } = input;
  if (existing === undefined) {
    return undefined;
  }
  if (existing.status === 'ok' && existing.inputHash === inputHash) {
    return {
      kind: 'reuse',
      output: existing.output ?? null,
      handle: containerHandleOf(node, existing.output ?? null),
    };
  }
  if (existing.status === 'failed') {
    return {
      kind: 'failed',
      error: existing.error ?? {
        code: 'internal_error',
        message: `container ${pathKey} failed`,
      },
      handle: containerErrorHandle(parentGraph, node),
    };
  }
  if (existing.status === 'indeterminate') {
    return {
      kind: 'indeterminate',
      error: existing.error ?? {
        code: 'indeterminate',
        message: `container ${pathKey} is indeterminate`,
        pathKey,
      },
    };
  }
  if (existing.status === 'cancelled') {
    return {
      kind: 'cancelled',
      ...(existing.error === null ? {} : { error: existing.error }),
    };
  }
  return undefined;
}

async function beginContainerStep(input: {
  session: WorkflowExecutionSession;
  existing: WorkflowStepRecord | undefined;
  node: WorkflowNode;
  pathKey: string;
  snapshot: Record<string, unknown>;
  inputHash: string;
  nowIso: string;
}): Promise<WorkflowStepRecord> {
  const { session, existing, node, pathKey, snapshot, inputHash, nowIso } = input;
  if (existing !== undefined) {
    const updated = await session.updateStep(pathKey, {
      status: 'running',
      inputHash,
      input: snapshot,
      output: undefined,
      error: null,
      settledAt: null,
      startedAt: existing.startedAt ?? nowIso,
    });
    return updated ?? existing;
  }
  const step = await session.insertStep({
    id: session.newId(),
    runId: session.run.id,
    pathKey,
    nodeId: node.id,
    nodeType: node.type,
    status: 'running',
    currentAttempt: 0,
    inputHash,
    input: snapshot,
    artifactRefs: [],
    error: null,
    startedAt: nowIso,
    settledAt: null,
    pendingIdempotencyKey: null,
  });
  await ensureContainerRunStarted(session);
  await incrementContainerUsage(session);
  await session.record('step.queued', { pathKey, nodeId: node.id, nodeType: node.type });
  await session.record('step.started', { pathKey, nodeId: node.id, nodeType: node.type });
  session.emitRun('updated');
  return step;
}

export async function prepareContainer(input: {
  session: WorkflowExecutionSession;
  node: WorkflowNode;
  pathKey: string;
  parentGraph: CompiledWorkflowGraph;
  expressionContext: WorkflowExpressionContext;
}): Promise<PreparedContainer> {
  const { session, node, pathKey, expressionContext } = input;
  const { input: snapshot, inputHash } = containerInputHash(
    node,
    expressionContext,
    input.parentGraph,
  );
  const existing = session.getStep(pathKey);
  const prepared = existingContainerResult({
    existing,
    pathKey,
    inputHash,
    node,
    parentGraph: input.parentGraph,
  });
  if (prepared !== undefined) {
    return prepared;
  }
  const step = await beginContainerStep({
    session,
    existing,
    node,
    pathKey,
    snapshot,
    inputHash,
    nowIso: session.nowIso(),
  });
  return { kind: 'run', step };
}

export async function succeedContainer(
  session: WorkflowExecutionSession,
  node: WorkflowNode,
  pathKey: string,
  output: unknown,
): Promise<GraphResult> {
  const handle = containerHandleOf(node, output);
  const nowIso = session.nowIso();
  const updated = await session.updateStep(pathKey, {
    status: 'ok',
    output,
    error: null,
    settledAt: nowIso,
  });
  await session.record('step.succeeded', {
    pathKey,
    nodeId: node.id,
    container: true,
    handle,
    ...(updated === undefined ? {} : { stepId: updated.id }),
  });
  session.emitRun('updated');
  return { kind: 'ok', output, handle };
}

export async function failContainer(input: {
  session: WorkflowExecutionSession;
  node: WorkflowNode;
  pathKey: string;
  parentGraph: CompiledWorkflowGraph;
  error: WorkflowRunError;
}): Promise<GraphResult> {
  const { session, node, pathKey, error } = input;
  const nowIso = session.nowIso();
  const handle = containerErrorHandle(input.parentGraph, node);
  if (error.code === 'indeterminate') {
    await session.updateStep(pathKey, {
      status: 'indeterminate',
      error,
      settledAt: nowIso,
    });
    await session.record('step.indeterminate', { pathKey, nodeId: node.id, error });
    session.emitRun('updated');
    return { kind: 'indeterminate', error };
  }
  if (error.code === 'cancelled') {
    await session.updateStep(pathKey, {
      status: 'cancelled',
      error,
      settledAt: nowIso,
    });
    await session.record('step.cancelled', { pathKey, nodeId: node.id, error });
    session.emitRun('updated');
    return { kind: 'cancelled', error };
  }
  await session.updateStep(pathKey, {
    status: 'failed',
    error,
    settledAt: nowIso,
  });
  await session.record('step.failed', { pathKey, nodeId: node.id, handle, error });
  session.emitRun('updated');
  return {
    kind: 'failed',
    error,
    handle,
    stopReason: stopReasonForErrorCode(error.code),
  };
}

function containerErrorHandle(
  parentGraph: CompiledWorkflowGraph,
  node: WorkflowNode,
): 'error' | 'fail' {
  const route = parentGraph.nodes[node.id]?.route.error;
  return route !== undefined && node.onError !== 'fail' ? 'error' : 'fail';
}

async function incrementContainerUsage(session: WorkflowExecutionSession): Promise<void> {
  const current = session.run.usage;
  await session.updateRun({
    usage: { ...current, steps: current.steps + 1 },
  });
}

export async function cancelActiveUnderPrefix(input: {
  session: WorkflowExecutionSession;
  prefix: string;
  reason: string;
  canceller?: WorkflowRunCanceller;
}): Promise<void> {
  const { session, prefix, reason, canceller } = input;
  const steps = session.getStepsUnder(prefix);
  for (const step of steps) {
    if (
      step.status !== 'running' &&
      step.status !== 'waiting' &&
      step.status !== 'waiting_capacity' &&
      step.status !== 'queued'
    ) {
      continue;
    }
    if (canceller !== undefined) {
      await canceller.cancelStepAttempts(session.run, step, reason);
    }
    const updated = await session.updateStep(step.pathKey, {
      status: 'cancelled',
      settledAt: session.nowIso(),
      error: {
        code: 'cancelled',
        message: reason,
        pathKey: step.pathKey,
      },
    });
    await session.record('step.cancelled', {
      pathKey: step.pathKey,
      nodeId: step.nodeId,
      reason,
    });
    if (updated !== undefined) {
      session.emitRun('updated');
    }
  }
}

export {
  containerItemFailure,
  hashContainerKey,
  outcomeOfScope,
} from './workflow-container.util.ts';
