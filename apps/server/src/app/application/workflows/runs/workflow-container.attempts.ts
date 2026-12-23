import type {
  WorkflowAttemptStatus,
  WorkflowHandle,
  WorkflowNode,
  WorkflowRunError,
} from '@harnesys/contracts';
import type {
  WorkflowAttemptRecord,
  WorkflowStepRecord,
} from '../../../domain/workflow/run/workflow-run.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';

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

export async function startContainerAttempt(input: {
  session: WorkflowExecutionSession;
  step: WorkflowStepRecord;
  node: WorkflowNode;
  pathKey: string;
  nowIso: string;
}): Promise<WorkflowStepRecord> {
  const { session, node, pathKey, nowIso } = input;
  let step = input.step;
  const attempts = await session.listAttempts(step);
  const running = attempts.find((entry) => entry.status === 'running');
  if (running !== undefined) {
    if (step.currentAttempt !== running.attempt) {
      step = (await session.updateStep(pathKey, { currentAttempt: running.attempt })) ?? step;
    }
    return step;
  }
  const latestAttempt = attempts.reduce((max, entry) => Math.max(max, entry.attempt), 0);
  const attemptNo = Math.max(step.currentAttempt, latestAttempt) + 1;
  const attempt: WorkflowAttemptRecord = {
    id: session.newId(),
    stepId: step.id,
    attempt: attemptNo,
    status: 'running',
    error: null,
    stallReason: null,
    childRunId: null,
    childThreadId: null,
    childWorkflowRunId: null,
    scriptRunId: null,
    humanTaskId: null,
    idempotencyKey: null,
    costUsd: 0,
    tokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    startedAt: nowIso,
    settledAt: null,
    durationMs: null,
  };
  await session.insertAttempt(attempt);
  step = (await session.updateStep(pathKey, { currentAttempt: attemptNo })) ?? step;
  await session.record('attempt.started', {
    pathKey,
    nodeId: node.id,
    nodeType: node.type,
    attempt: attemptNo,
    container: true,
  });
  return step;
}

export async function settleContainerAttempt(input: {
  session: WorkflowExecutionSession;
  pathKey: string;
  status: WorkflowAttemptStatus;
  error: WorkflowRunError | null;
  nowIso: string;
}): Promise<{ attempt: number; durationMs: number } | undefined> {
  const { session, pathKey, status, error, nowIso } = input;
  const step = session.getStep(pathKey);
  if (step === undefined || step.currentAttempt <= 0) {
    return undefined;
  }
  const attempts = await session.listAttempts(step);
  const active = attempts.find(
    (entry) => entry.attempt === step.currentAttempt && entry.status === 'running',
  );
  if (active === undefined) {
    return undefined;
  }
  const startedMs = Date.parse(active.startedAt);
  const durationMs = Number.isFinite(startedMs) ? Math.max(0, session.nowMs() - startedMs) : 0;
  await session.updateAttempt(step, active.attempt, {
    status,
    error,
    settledAt: nowIso,
    durationMs,
  });
  return { attempt: active.attempt, durationMs };
}

export function attachPartialToError(
  error: WorkflowRunError,
  partialOutput: unknown,
): WorkflowRunError {
  const existingDetails =
    error.details !== null && typeof error.details === 'object' && !Array.isArray(error.details)
      ? (error.details as Record<string, unknown>)
      : {};
  return {
    ...error,
    details: { ...existingDetails, partial: partialOutput },
  };
}
