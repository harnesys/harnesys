import {
  WorkflowAmendmentSchema,
  WorkflowArtifactSchema,
  type WorkflowEvent,
  type WorkflowEventType,
  type WorkflowHumanTask,
  WorkflowHumanTaskResponseSchema,
  WorkflowHumanTaskSchema,
  type WorkflowHumanTaskStatus,
  WorkflowOutcomeSchema,
  type WorkflowRun,
  WorkflowRunErrorCodeSchema,
  WorkflowRunErrorSchema,
  WorkflowRunSchema,
  type WorkflowRunStatus,
  WorkflowRunStatusSchema,
  WorkflowStopReasonSchema,
} from '@harnesys/contracts';
import { applyStepEvent } from './run-sse-step';
import { asRecord, type RunSseEffect, type RunSseWorkingState } from './run-sse-types';

function runStatusFromEventType(type: WorkflowEventType): WorkflowRunStatus | undefined {
  switch (type) {
    case 'run.queued':
      return 'queued';
    case 'run.started':
      return 'running';
    case 'run.paused':
      return 'paused';
    case 'run.resumed':
      return 'running';
    default:
      return undefined;
  }
}

interface RunFieldResult {
  run: WorkflowRun;
  changed: boolean;
}

function applyRunLifecycle(
  run: WorkflowRun,
  type: WorkflowEventType,
  payload: Record<string, unknown>,
  createdAt: string,
): RunFieldResult {
  const next: WorkflowRun = { ...run };
  let changed = false;
  const status =
    payload.status === undefined ? null : WorkflowRunStatusSchema.safeParse(payload.status);
  if (status?.success === true) {
    next.status = status.data;
    changed = true;
  }
  const outcome =
    payload.outcome === undefined ? null : WorkflowOutcomeSchema.safeParse(payload.outcome);
  if (outcome?.success === true) {
    next.outcome = outcome.data;
    changed = true;
  }
  const inferred = runStatusFromEventType(type);
  if (!changed && inferred !== undefined) {
    next.status = inferred;
    changed = true;
  }
  if (type === 'run.settled') {
    if (outcome?.success === true) {
      next.status = outcome.data;
      next.outcome = outcome.data;
    }
    next.settledAt =
      typeof payload.settledAt === 'string' ? payload.settledAt : (next.settledAt ?? createdAt);
    changed = true;
  }
  return { run: next, changed };
}

function applyRunDiagnostics(run: WorkflowRun, payload: Record<string, unknown>): RunFieldResult {
  const next: WorkflowRun = { ...run };
  let changed = false;
  if (payload.errorCode !== undefined) {
    const parsed = WorkflowRunErrorCodeSchema.safeParse(payload.errorCode);
    if (parsed.success) {
      next.errorCode = parsed.data;
      changed = true;
    }
  }
  if (payload.stopReason !== undefined) {
    const parsed = WorkflowStopReasonSchema.safeParse(payload.stopReason);
    if (parsed.success) {
      next.stopReason = parsed.data;
      changed = true;
    }
  }
  if (payload.error === undefined) {
    return { run: next, changed };
  }
  if (payload.error === null) {
    next.error = null;
    return { run: next, changed: true };
  }
  const parsedError = WorkflowRunErrorSchema.safeParse(payload.error);
  if (parsedError.success) {
    next.error = parsedError.data;
    changed = true;
  }
  return { run: next, changed };
}

function applyRunTimingAndWait(run: WorkflowRun, payload: Record<string, unknown>): RunFieldResult {
  const next: WorkflowRun = { ...run };
  let changed = false;
  if (typeof payload.waitingReason === 'string' || payload.waitingReason === null) {
    next.waitingReason = payload.waitingReason;
    changed = true;
  }
  if (typeof payload.startedAt === 'string' || payload.startedAt === null) {
    next.startedAt = payload.startedAt;
    changed = true;
  }
  if (typeof payload.settledAt === 'string' || payload.settledAt === null) {
    next.settledAt = payload.settledAt;
    changed = true;
  }
  return { run: next, changed };
}

function applyRunFields(
  run: WorkflowRun,
  type: WorkflowEventType,
  payload: Record<string, unknown>,
  createdAt: string,
): RunFieldResult {
  const lifecycle = applyRunLifecycle(run, type, payload, createdAt);
  const diagnostics = applyRunDiagnostics(lifecycle.run, payload);
  const timing = applyRunTimingAndWait(diagnostics.run, payload);
  return {
    run: timing.run,
    changed: lifecycle.changed || diagnostics.changed || timing.changed,
  };
}

function applyRunEvent(
  working: RunSseWorkingState,
  type: WorkflowEventType,
  payload: Record<string, unknown>,
  createdAt: string,
  effects: RunSseEffect[],
): void {
  const directRun = payload.run === undefined ? null : WorkflowRunSchema.safeParse(payload.run);
  if (directRun?.success === true) {
    working.run = directRun.data;
    return;
  }
  if (working.run === null) {
    effects.push({ kind: 'sync' });
    return;
  }
  const result = applyRunFields(working.run, type, payload, createdAt);
  if (result.changed) {
    working.run = result.run;
  } else {
    effects.push({ kind: 'sync' });
  }
}

function humanTaskStatusForEvent(type: WorkflowEventType): WorkflowHumanTaskStatus | null {
  if (type === 'human.responded') {
    return 'answered';
  }
  if (type === 'human.expired') {
    return 'expired';
  }
  if (type === 'human.cancelled') {
    return 'cancelled';
  }
  return null;
}

function updatedHumanTask(
  existing: WorkflowHumanTask,
  type: WorkflowEventType,
  payload: Record<string, unknown>,
  createdAt: string,
): WorkflowHumanTask | null {
  const status = humanTaskStatusForEvent(type);
  if (status === null) {
    return null;
  }
  const next: WorkflowHumanTask = { ...existing, status };
  if (typeof payload.answeredAt === 'string') {
    next.answeredAt = payload.answeredAt;
  } else if (type === 'human.responded') {
    next.answeredAt = createdAt;
  }
  if (type === 'human.responded' && payload.response !== undefined) {
    const response = WorkflowHumanTaskResponseSchema.safeParse(payload.response);
    if (response.success) {
      next.response = response.data;
    }
  }
  return next;
}

function applyHumanEvent(
  working: RunSseWorkingState,
  type: WorkflowEventType,
  payload: Record<string, unknown>,
  createdAt: string,
  effects: RunSseEffect[],
): void {
  const parsedTask = WorkflowHumanTaskSchema.safeParse(
    payload.task ?? payload.humanTask ?? payload,
  );
  if (parsedTask.success) {
    working.humanTasks.set(parsedTask.data.id, parsedTask.data);
    return;
  }
  const taskId = typeof payload.taskId === 'string' ? payload.taskId : null;
  const existing = taskId === null ? undefined : working.humanTasks.get(taskId);
  const updated =
    existing === undefined ? null : updatedHumanTask(existing, type, payload, createdAt);
  if (taskId !== null && updated !== null) {
    working.humanTasks.set(taskId, updated);
    return;
  }
  effects.push({ kind: 'sync' });
}

function applyArtifactEvent(
  working: RunSseWorkingState,
  payload: Record<string, unknown>,
  effects: RunSseEffect[],
): void {
  const parsed = WorkflowArtifactSchema.safeParse(payload.artifact ?? payload);
  if (!parsed.success) {
    effects.push({ kind: 'sync' });
    return;
  }
  const index = working.artifacts.findIndex((artifact) => artifact.id === parsed.data.id);
  if (index >= 0) {
    const next = [...working.artifacts];
    next[index] = parsed.data;
    working.artifacts = next;
  } else {
    working.artifacts = [...working.artifacts, parsed.data];
  }
}

function applyAmendmentEvent(
  working: RunSseWorkingState,
  payload: Record<string, unknown>,
  effects: RunSseEffect[],
): void {
  const parsed = WorkflowAmendmentSchema.safeParse(payload.amendment ?? payload);
  if (!parsed.success) {
    effects.push({ kind: 'sync' });
    return;
  }
  if (!working.amendments.some((amendment) => amendment.id === parsed.data.id)) {
    working.amendments = [...working.amendments, parsed.data];
  }
}

function dispatchByEventType(
  working: RunSseWorkingState,
  event: WorkflowEvent,
  payload: Record<string, unknown>,
  effects: RunSseEffect[],
): boolean {
  if (event.type.startsWith('step.') || event.type.startsWith('attempt.')) {
    applyStepEvent(working, event.type, payload, effects);
    return true;
  }
  if (event.type.startsWith('run.')) {
    applyRunEvent(working, event.type, payload, event.createdAt, effects);
    return true;
  }
  if (event.type.startsWith('human.')) {
    applyHumanEvent(working, event.type, payload, event.createdAt, effects);
    return true;
  }
  if (event.type.startsWith('llm.')) {
    return true;
  }
  if (event.type === 'artifact.created') {
    applyArtifactEvent(working, payload, effects);
    return true;
  }
  if (event.type === 'amendment.created') {
    applyAmendmentEvent(working, payload, effects);
    return true;
  }
  return false;
}

export function applyWorkflowEvent(
  working: RunSseWorkingState,
  event: WorkflowEvent,
  effects: RunSseEffect[],
): void {
  if (working.run !== null && working.run.id !== event.runId) {
    return;
  }
  if (event.seq <= working.lastSeq) {
    return;
  }
  working.lastSeq = event.seq;
  working.events = [...working.events, event].slice(-200);
  const payload = asRecord(event.payload) ?? {};
  if (!dispatchByEventType(working, event, payload, effects)) {
    effects.push({ kind: 'sync' });
  }
}
