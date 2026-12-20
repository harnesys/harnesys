import {
  type WorkflowAttempt,
  WorkflowAttemptSchema,
  type WorkflowEventType,
  WorkflowRunErrorSchema,
  type WorkflowStep,
  WorkflowStepSchema,
  type WorkflowStepStatus,
  WorkflowStepStatusSchema,
} from '@harnesys/contracts';
import type { RunSseEffect, RunSseWorkingState } from './run-sse-types';
import { asRecord } from './run-sse-types';

function stepStatusFromEventType(type: WorkflowEventType): WorkflowStepStatus | undefined {
  switch (type) {
    case 'step.queued':
      return 'queued';
    case 'step.started':
      return 'running';
    case 'step.waiting':
      return 'waiting';
    case 'step.succeeded':
      return 'ok';
    case 'step.failed':
      return 'failed';
    case 'step.skipped':
      return 'skipped';
    case 'step.cancelled':
      return 'cancelled';
    case 'step.indeterminate':
      return 'indeterminate';
    default:
      return undefined;
  }
}

function parseStepCandidate(candidate: unknown): WorkflowStep | null {
  if (candidate === null || candidate === undefined) {
    return null;
  }
  const parsed = WorkflowStepSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

function parseAttemptCandidate(candidate: unknown): WorkflowAttempt | null {
  if (candidate === null || candidate === undefined || typeof candidate === 'number') {
    return null;
  }
  const parsed = WorkflowAttemptSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

function upsertAttempt(
  existing: readonly WorkflowAttempt[] | undefined,
  attempt: WorkflowAttempt,
): WorkflowAttempt[] {
  const next = [...(existing ?? [])];
  const index = next.findIndex((entry) => entry.attempt === attempt.attempt);
  if (index >= 0) {
    next[index] = attempt;
  } else {
    next.push(attempt);
  }
  next.sort((left, right) => left.attempt - right.attempt);
  return next;
}

function stepPathFromPayload(payload: Record<string, unknown>): string | null {
  if (typeof payload.pathKey === 'string' && payload.pathKey.length > 0) {
    return payload.pathKey;
  }
  if (typeof payload.stepPathKey === 'string' && payload.stepPathKey.length > 0) {
    return payload.stepPathKey;
  }
  const nested = asRecord(payload.step);
  if (nested !== null && typeof nested.pathKey === 'string' && nested.pathKey.length > 0) {
    return nested.pathKey;
  }
  return null;
}

function mergeOptionalFields(
  step: WorkflowStep,
  payload: Record<string, unknown>,
): { step: WorkflowStep; changed: boolean } {
  const next: WorkflowStep = { ...step };
  let changed = false;
  if (typeof payload.startedAt === 'string' || payload.startedAt === null) {
    next.startedAt = payload.startedAt;
    changed = true;
  }
  if (typeof payload.settledAt === 'string' || payload.settledAt === null) {
    next.settledAt = payload.settledAt;
    changed = true;
  }
  if (payload.output !== undefined) {
    next.output = payload.output;
    changed = true;
  }
  if (payload.input !== undefined) {
    next.input = payload.input;
    changed = true;
  }
  if (payload.error === null) {
    next.error = null;
    changed = true;
  } else if (payload.error !== undefined) {
    const error = WorkflowRunErrorSchema.safeParse(payload.error);
    if (error.success) {
      next.error = error.data;
      changed = true;
    }
  }
  if (Array.isArray(payload.artifactRefs)) {
    next.artifactRefs = payload.artifactRefs.filter(
      (entry): entry is string => typeof entry === 'string',
    );
    changed = true;
  }
  return { step: next, changed };
}

function applyAttemptEvent(
  step: WorkflowStep,
  payload: Record<string, unknown>,
): { step: WorkflowStep; changed: boolean } {
  const attempt = parseAttemptCandidate(payload.attempt);
  if (attempt === null) {
    return { step, changed: false };
  }
  const next: WorkflowStep = {
    ...step,
    attempts: upsertAttempt(step.attempts, attempt),
    currentAttempt: Math.max(step.currentAttempt, attempt.attempt),
  };
  if (step.status === 'queued' && attempt.status === 'running') {
    next.status = 'running';
  }
  if (attempt.error !== null && attempt.error !== undefined) {
    next.error = attempt.error;
  }
  return { step: next, changed: true };
}

function applyStatusAndAttemptFields(
  step: WorkflowStep,
  type: WorkflowEventType,
  payload: Record<string, unknown>,
): { step: WorkflowStep; changed: boolean } {
  let next = step;
  let changed = false;
  const explicit =
    payload.status === undefined ? null : WorkflowStepStatusSchema.safeParse(payload.status);
  const status = explicit?.success === true ? explicit.data : stepStatusFromEventType(type);
  if (status !== undefined) {
    next = { ...next, status };
    changed = true;
  }
  if (typeof payload.currentAttempt === 'number' && payload.currentAttempt > 0) {
    next = { ...next, currentAttempt: payload.currentAttempt };
    changed = true;
  } else if (typeof payload.attempt === 'number' && payload.attempt > 0) {
    next = { ...next, currentAttempt: Math.max(next.currentAttempt, payload.attempt) };
    changed = true;
  }
  return { step: next, changed };
}

function applyStepPayloadUpdate(
  existing: WorkflowStep,
  type: WorkflowEventType,
  payload: Record<string, unknown>,
): { step: WorkflowStep; changed: boolean; refetch: boolean } {
  const merged = mergeOptionalFields(existing, payload);
  let next = merged.step;
  let changed = merged.changed;
  let refetch = false;
  if (type.startsWith('attempt.')) {
    const attemptResult = applyAttemptEvent(next, payload);
    next = attemptResult.step;
    changed = changed || attemptResult.changed;
    if (!attemptResult.changed) {
      refetch = true;
    }
  }
  const statusResult = applyStatusAndAttemptFields(next, type, payload);
  next = statusResult.step;
  changed = changed || statusResult.changed;
  return { step: next, changed, refetch };
}

export function applyStepEvent(
  working: RunSseWorkingState,
  type: WorkflowEventType,
  payload: Record<string, unknown>,
  effects: RunSseEffect[],
): void {
  const directStep = parseStepCandidate(payload.step) ?? parseStepCandidate(payload);
  if (directStep !== null) {
    working.steps.set(directStep.pathKey, directStep);
    return;
  }
  const pathKey = stepPathFromPayload(payload);
  if (pathKey === null) {
    effects.push({ kind: 'refetch' });
    return;
  }
  const existing = working.steps.get(pathKey);
  if (existing === undefined) {
    effects.push({ kind: 'refetch' });
    return;
  }
  const result = applyStepPayloadUpdate(existing, type, payload);
  if (result.refetch || !result.changed) {
    effects.push({ kind: 'refetch' });
    return;
  }
  working.steps.set(pathKey, result.step);
}
