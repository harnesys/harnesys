import type { WorkflowNode } from '@harnesys/contracts';
import type { CompiledWorkflowGraph, WorkflowExpressionContext } from 'harnesys';
import { sha256Hex } from 'harnesys';
import type {
  WorkflowAttemptRecord,
  WorkflowStepRecord,
} from '../../../domain/workflow/run/workflow-run.ts';
import { createAttemptContext } from './workflow-attempt-context.ts';
import { checkRunBudgetBeforeAttempt } from './workflow-budget.policy.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';
import type {
  AttemptOutcome,
  LeafStepResult,
  PreAttemptDecline,
  PreAttemptFailure,
  PreAttemptResult,
} from './workflow-node-context.ts';
import type { RunLeafInput } from './workflow-step.lifecycle.ts';
import type { WorkflowStepOutcomeWriter } from './workflow-step-outcomes.ts';

export interface AttemptStartInput extends RunLeafInput {
  existing: WorkflowStepRecord | undefined;
  attemptNo: number;
  effectiveInput: unknown;
  storedHash: string;
  hasErrorEdge: boolean;
}

export async function startNewAttempt(
  input: AttemptStartInput,
  outcomes: WorkflowStepOutcomeWriter,
): Promise<LeafStepResult> {
  if (input.node.type === 'agent') {
    return await input.session.withAgentStartLock(
      async () => await startNewAttemptUnlocked(input, outcomes),
    );
  }
  return await startNewAttemptUnlocked(input, outcomes);
}

async function startNewAttemptUnlocked(
  input: AttemptStartInput,
  outcomes: WorkflowStepOutcomeWriter,
): Promise<LeafStepResult> {
  const guard = await attemptGuard(input, outcomes);
  if (guard !== undefined) {
    return guard;
  }
  const {
    session,
    node,
    pathKey,
    graph,
    scopePrefix,
    existing,
    effectiveInput,
    storedHash,
    hasErrorEdge,
  } = input;
  const nowIso = session.nowIso();
  await session.assertActiveRun();
  await ensureRunStarted(session);
  let step = await ensureQueuedStep(input, existing);
  await incrementUsage(session, node.type);
  const attemptIdempotencyKey =
    step.pendingIdempotencyKey ??
    `wf:${sha256Hex(`${session.run.id}:${pathKey}:${input.attemptNo}`)}`;
  const attempt: WorkflowAttemptRecord = {
    id: session.newId(),
    stepId: step.id,
    attempt: input.attemptNo,
    status: 'running',
    error: null,
    stallReason: null,
    childRunId: null,
    childThreadId: null,
    childWorkflowRunId: null,
    scriptRunId: null,
    humanTaskId: null,
    idempotencyKey: attemptIdempotencyKey,
    costUsd: 0,
    tokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    startedAt: nowIso,
    settledAt: null,
    durationMs: null,
  };
  await session.insertAttempt(attempt);
  const firstStart = step.startedAt === null;
  step =
    (await session.updateStep(pathKey, {
      status: 'running',
      currentAttempt: input.attemptNo,
      input: effectiveInput,
      inputHash: storedHash,
      output: undefined,
      error: null,
      artifactRefs: [],
      startedAt: step.startedAt ?? nowIso,
      settledAt: null,
      pendingIdempotencyKey: null,
    })) ?? step;
  if (firstStart) {
    await session.record('step.started', {
      pathKey,
      nodeId: node.id,
      nodeType: node.type,
      attempt: attempt.attempt,
    });
  }
  await session.record('attempt.started', {
    pathKey,
    attempt: attempt.attempt,
    nodeId: node.id,
    nodeType: node.type,
    inputHash: storedHash,
  });
  session.emitRun('updated');
  const ctx = createAttemptContext({
    session,
    node,
    graph,
    scopePrefix,
    pathKey,
    step,
    attempt,
    input: effectiveInput,
    expressionContext: input.expressionContext,
    hasErrorEdge,
  });
  const outcome: AttemptOutcome = await input.execute(ctx);
  if (outcome.kind === 'pending') {
    return {
      kind: 'pending',
      stepStatus: outcome.stepStatus ?? (await session.getStep(pathKey))?.status ?? 'running',
    };
  }
  return await outcomes.finishAttempt(ctx, outcome);
}

async function attemptGuard(
  input: AttemptStartInput,
  outcomes: WorkflowStepOutcomeWriter,
): Promise<LeafStepResult | undefined> {
  const { session, node, existing } = input;
  if (session.run.status === 'paused' || session.run.stopReason === 'user-stop') {
    return { kind: 'pending', stepStatus: existing?.status ?? 'queued' };
  }
  const budget = checkRunBudgetBeforeAttempt(session, node.type);
  if (budget.kind === 'blocked') {
    return { ...budget, kind: 'blocked' };
  }
  if (input.preAttempt !== undefined) {
    const pre = await input.preAttempt(input.attemptNo);
    if (pre.kind === 'waiting') {
      return await settlePreAttemptWaiting(input, pre);
    }
    if (pre.kind === 'failed') {
      return await settlePreAttemptFailure(input, pre, outcomes);
    }
  }
  return undefined;
}

async function ensureQueuedStep(
  input: AttemptStartInput,
  existing: WorkflowStepRecord | undefined,
): Promise<WorkflowStepRecord> {
  const { session, node, pathKey, effectiveInput, storedHash } = input;
  if (existing === undefined) {
    const inserted = await session.insertStep({
      id: session.newId(),
      runId: session.run.id,
      pathKey,
      nodeId: node.id,
      nodeType: node.type,
      status: 'queued',
      currentAttempt: 0,
      inputHash: storedHash,
      input: effectiveInput,
      output: undefined,
      artifactRefs: [],
      error: null,
      startedAt: null,
      settledAt: null,
      pendingIdempotencyKey: null,
    });
    await session.record('step.queued', { pathKey, nodeId: node.id, nodeType: node.type });
    return inserted;
  }
  return (
    (await session.updateStep(pathKey, {
      status: 'queued',
      inputHash: storedHash,
      input: effectiveInput,
      output: undefined,
      error: null,
      settledAt: null,
      startedAt: null,
    })) ?? existing
  );
}

export async function settlePreAttemptWaiting(
  input: RunLeafInput & {
    existing: WorkflowStepRecord | undefined;
    effectiveInput: unknown;
    storedHash: string;
  },
  pre: PreAttemptDecline,
): Promise<LeafStepResult> {
  const { session, node, pathKey, existing, effectiveInput, storedHash } = input;
  const nowIso = session.nowIso();
  const previousStatus = existing?.status;
  let step = existing;
  if (step === undefined) {
    step = await session.insertStep({
      id: session.newId(),
      runId: session.run.id,
      pathKey,
      nodeId: node.id,
      nodeType: node.type,
      status: pre.status,
      currentAttempt: 0,
      inputHash: storedHash,
      input: effectiveInput,
      artifactRefs: [],
      error: null,
      startedAt: null,
      settledAt: null,
      pendingIdempotencyKey: null,
    });
    await session.record('step.queued', { pathKey, nodeId: node.id, nodeType: node.type });
  } else if (step.status !== pre.status) {
    step =
      (await session.updateStep(pathKey, {
        status: pre.status,
        inputHash: storedHash,
        input: effectiveInput,
        error: null,
        output: undefined,
        settledAt: null,
      })) ?? step;
  }
  if (previousStatus !== pre.status) {
    await session.record('step.waiting', {
      pathKey,
      nodeId: node.id,
      kind: 'capacity',
      reason: pre.reason,
      ...(pre.details ?? {}),
      at: nowIso,
    });
  }
  if (session.run.status !== 'paused') {
    await session.updateRun({ status: pre.status, waitingReason: pre.reason });
    session.emitRun('updated');
  }
  return { kind: 'pending', stepStatus: pre.status };
}

export async function settlePreAttemptFailure(
  input: RunLeafInput & {
    existing: WorkflowStepRecord | undefined;
    effectiveInput: unknown;
    storedHash: string;
    hasErrorEdge: boolean;
  },
  pre: PreAttemptFailure,
  outcomes: WorkflowStepOutcomeWriter,
): Promise<LeafStepResult> {
  const { session, node, pathKey, existing, effectiveInput, storedHash, hasErrorEdge } = input;
  const nowIso = session.nowIso();
  let step = existing;
  if (step === undefined) {
    step = await session.insertStep({
      id: session.newId(),
      runId: session.run.id,
      pathKey,
      nodeId: node.id,
      nodeType: node.type,
      status: 'failed',
      currentAttempt: 0,
      inputHash: storedHash,
      input: effectiveInput,
      artifactRefs: [],
      error: pre.error,
      startedAt: null,
      settledAt: nowIso,
      pendingIdempotencyKey: null,
    });
    await session.record('step.queued', { pathKey, nodeId: node.id, nodeType: node.type });
  } else {
    step =
      (await session.updateStep(pathKey, {
        status: 'failed',
        error: pre.error,
        output: undefined,
        settledAt: nowIso,
        inputHash: storedHash,
        input: effectiveInput,
      })) ?? step;
  }
  const handle = hasErrorEdge && node.onError !== 'fail' ? 'error' : 'fail';
  await session.record('step.failed', {
    pathKey,
    nodeId: node.id,
    error: pre.error,
    handle,
  });
  session.emitRun('updated');
  await outcomes.audit(session, node, pathKey, 'failed');
  return {
    kind: 'failed',
    error: pre.error,
    handle,
    step,
  };
}

async function ensureRunStarted(session: WorkflowExecutionSession): Promise<void> {
  const action = await session.ensureRunStarted();
  if (action === 'started') {
    const startedAt = session.run.startedAt ?? session.nowIso();
    await session.record('run.started', { startedAt });
    session.emitRun('started');
    return;
  }
  if (action === 'updated') {
    session.emitRun('updated');
  }
}

async function incrementUsage(session: WorkflowExecutionSession, nodeType: string): Promise<void> {
  await session.incrementRunUsage({
    steps: 1,
    agentCalls: nodeType === 'agent' ? 1 : 0,
  });
}

export function emptyPreAttempt(): PreAttemptResult {
  return { kind: 'ok' };
}

export type { CompiledWorkflowGraph, WorkflowExpressionContext, WorkflowNode };
