import {
  type RunRecord,
  repairPromptFor,
  type SessionEvent,
  type StructuredOutputValidationResult,
  validateStructuredOutput,
} from 'harnesys';
import type { SendThreadRunRequest } from '../../application/threads/send-thread-run.use-case.ts';
import type { PlacementTrigger } from '../../domain/fleet/pending-placement.ts';
import {
  countStructuredOutputRepairAttempts,
  errorCodeOf,
  errorMessageOf,
  MAX_STRUCTURED_OUTPUT_REPAIR_ATTEMPTS,
  STRUCTURED_OUTPUT_REPAIR_MARKER,
  workflowAgentStepRepairRunIdOf,
} from './agent-step-runner.helpers.ts';
import { inspectAgentStep } from './agent-step-runner.inspect.ts';
import type {
  WorkflowAgentStepInspectInput,
  WorkflowAgentStepRunnerDeps,
  WorkflowAgentStepState,
} from './agent-step-runner.types.ts';

type FailedState = Extract<WorkflowAgentStepState, { status: 'failed' }>;

interface RepairContext {
  deps: WorkflowAgentStepRunnerDeps;
  input: WorkflowAgentStepInspectInput;
  state: FailedState;
  rawText: string;
  validation: StructuredOutputValidationResult;
  repairAttempts: number;
  repairRunId: string;
}

const TERMINAL_RUN_STATUSES: ReadonlySet<string> = new Set([
  'completed',
  'failed',
  'cancelled',
  'dead_lettered',
]);

function failedState(
  state: FailedState,
  code: string,
  message: string,
  details?: Record<string, unknown>,
): WorkflowAgentStepState {
  return {
    ...state,
    error: {
      code,
      message,
      ...(details === undefined ? {} : { details }),
    },
  };
}

interface ThreadWorkflowInfo {
  agentId?: string;
  skills?: string[];
  trigger?: PlacementTrigger;
  startedByUserId?: string;
}

function triggerOf(value: unknown): PlacementTrigger | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const rec = value as { kind?: unknown; id?: unknown };
  if (
    (rec.kind === 'chat' ||
      rec.kind === 'issue' ||
      rec.kind === 'schedule' ||
      rec.kind === 'webhook' ||
      rec.kind === 'connector') &&
    typeof rec.id === 'string' &&
    rec.id.length > 0
  ) {
    return { kind: rec.kind, id: rec.id };
  }
  return undefined;
}

function workflowInfoOf(metadata: Record<string, unknown> | undefined): ThreadWorkflowInfo {
  const workflow = metadata?.workflow;
  if (typeof workflow !== 'object' || workflow === null) {
    return {};
  }
  const rec = workflow as {
    agentId?: unknown;
    skills?: unknown;
    trigger?: unknown;
    startedByUserId?: unknown;
  };
  const trigger = triggerOf(rec.trigger);
  const skills = Array.isArray(rec.skills)
    ? rec.skills.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0)
    : [];
  return {
    ...(typeof rec.agentId === 'string' && rec.agentId.length > 0 ? { agentId: rec.agentId } : {}),
    ...(skills.length > 0 ? { skills } : {}),
    ...(trigger === undefined ? {} : { trigger }),
    ...(typeof rec.startedByUserId === 'string' && rec.startedByUserId.length > 0
      ? { startedByUserId: rec.startedByUserId }
      : {}),
  };
}

async function resolveThreadInfo(
  deps: WorkflowAgentStepRunnerDeps,
  input: WorkflowAgentStepInspectInput,
  state: FailedState,
): Promise<ThreadWorkflowInfo> {
  if (typeof deps.threads.findById === 'function') {
    const thread = await deps.threads.findById(input.orgId, state.threadId);
    const fromThread = workflowInfoOf(thread?.metadata);
    if (fromThread.agentId !== undefined) {
      return fromThread;
    }
  }
  const lifecycle = await deps.executor.lifecycle(input.orgId);
  const agentId = (await lifecycle.get(state.runId))?.agentId;
  return agentId === undefined ? {} : { agentId };
}

async function threadEventsOf(
  deps: WorkflowAgentStepRunnerDeps,
  input: WorkflowAgentStepInspectInput,
  threadId: string,
): Promise<SessionEvent[]> {
  const eventsStore = await deps.executor.events(input.orgId);
  if (typeof eventsStore.listByThread !== 'function') {
    return [];
  }
  return await eventsStore.listByThread(threadId);
}

function queuedRepairState(
  state: FailedState,
  runId: string,
  status: 'queued' | 'running',
): WorkflowAgentStepState {
  return {
    status,
    threadId: state.threadId,
    runId,
    usage: state.usage,
    ...(state.startedAt === undefined ? {} : { startedAt: state.startedAt }),
  };
}

function deferredRepairState(
  state: FailedState,
  runId: string,
  waitingForProfileId: string | undefined,
): WorkflowAgentStepState {
  return {
    status: 'deferred',
    threadId: state.threadId,
    runId,
    code: 'capacity_queued',
    reason: 'agent step repair run is waiting for placement/capacity',
    ...(waitingForProfileId === undefined ? {} : { details: { waitingForProfileId } }),
    usage: state.usage,
    ...(state.startedAt === undefined ? {} : { startedAt: state.startedAt }),
  };
}

function exhaustedRepairState(context: RepairContext): WorkflowAgentStepState {
  const { state, rawText, validation, repairAttempts } = context;
  return failedState(
    state,
    'schema_repair_exhausted',
    `structured output invalid after ${repairAttempts} repair attempt(s): ${state.error.message}`,
    {
      ...(state.error.details ?? {}),
      rawText: rawText.length > 0 ? rawText : null,
      issues: validation.issues,
      repairAttempts,
    },
  );
}

function isInvalidStructuredState(state: WorkflowAgentStepState): state is FailedState {
  return state.status === 'failed' && state.error.code === 'invalid_structured_output';
}

async function existingRepairOutcome(
  context: RepairContext,
  existing: RunRecord | null,
): Promise<WorkflowAgentStepState | undefined> {
  if (existing === null) {
    return undefined;
  }
  const { deps, input, state, repairRunId, repairAttempts } = context;
  if (TERMINAL_RUN_STATUSES.has(existing.status)) {
    const inspected = await inspectAgentStep(deps, { ...input, runId: repairRunId });
    if (!isInvalidStructuredState(inspected)) {
      return inspected;
    }
    const nextEvents = await threadEventsOf(deps, input, state.threadId);
    if (countStructuredOutputRepairAttempts(nextEvents) <= repairAttempts) {
      return inspected;
    }
    return await repairInvalidStructuredOutput(deps, input, inspected);
  }
  if (existing.status === 'waiting' || existing.status === 'needs_input') {
    return await inspectAgentStep(deps, { ...input, runId: repairRunId });
  }
  return queuedRepairState(state, repairRunId, existing.status === 'queued' ? 'queued' : 'running');
}

function rejectedRepairStart(
  state: FailedState,
  accepted: {
    status: 'stored';
    reason: string;
    message?: string;
  },
): WorkflowAgentStepState {
  return failedState(
    state,
    'workflow_step_start_rejected',
    accepted.message ??
      `workflow agent step repair run was stored instead of started (${accepted.reason})`,
    { reason: accepted.reason, threadId: state.threadId },
  );
}

function repairRequestOf(
  context: RepairContext,
  info: ThreadWorkflowInfo & { agentId: string },
): SendThreadRunRequest {
  const { input, state, rawText, validation } = context;
  const text = [
    STRUCTURED_OUTPUT_REPAIR_MARKER,
    repairPromptFor({
      schema: input.outputSchema,
      rawText,
      issues: validation.issues,
    }),
  ].join('\n');
  return {
    orgId: input.orgId,
    threadId: state.threadId,
    runId: context.repairRunId,
    attribution: {
      via: 'agent',
      ...(info.startedByUserId === undefined ? {} : { startedByUserId: info.startedByUserId }),
    },
    trigger: info.trigger ?? { kind: 'chat', id: state.threadId },
    body: {
      text,
      agentId: info.agentId,
      origin: 'workflow',
      ...(info.skills === undefined || info.skills.length === 0 ? {} : { skills: info.skills }),
    },
  };
}

async function startRepairRun(
  context: RepairContext,
  info: ThreadWorkflowInfo & { agentId: string },
): Promise<WorkflowAgentStepState> {
  const { deps, state } = context;
  try {
    const sent = await deps.sendThreadRun.executeWithDeferral(repairRequestOf(context, info), {});
    const accepted = sent.accepted;
    if (accepted.status === 'stored') {
      return rejectedRepairStart(state, accepted);
    }
    if (accepted.status === 'waiting') {
      return deferredRepairState(state, accepted.runId, accepted.waitingForProfileId);
    }
    if (accepted.status === 'failed') {
      return failedState(
        state,
        'workflow_step_start_rejected',
        `workflow agent step repair run failed to start (${accepted.status})`,
        { reason: accepted.status, threadId: state.threadId },
      );
    }
    return queuedRepairState(state, context.repairRunId, 'queued');
  } catch (error) {
    return failedState(
      state,
      errorCodeOf(error) || 'workflow_step_start_failed',
      errorMessageOf(error),
      state.error.details,
    );
  }
}

/**
 * When a structured agent answer is invalid, continue the same hidden thread
 * with a corrective prompt instead of rerunning the workflow step from scratch.
 * The original run and each repair run share the thread, so tool side effects and
 * history stay visible while model output is corrected in place.
 */
export async function repairInvalidStructuredOutput(
  deps: WorkflowAgentStepRunnerDeps,
  input: WorkflowAgentStepInspectInput,
  state: WorkflowAgentStepState,
): Promise<WorkflowAgentStepState> {
  if (
    input.outputSchema === undefined ||
    !isInvalidStructuredState(state) ||
    state.threadId.length === 0
  ) {
    return state;
  }
  const threadEvents = await threadEventsOf(deps, input, state.threadId);
  const repairAttempts = countStructuredOutputRepairAttempts(threadEvents);
  const rawText =
    typeof state.error.details?.rawText === 'string' ? state.error.details.rawText : '';
  const validation = validateStructuredOutput(rawText, input.outputSchema);
  const repairRunId = workflowAgentStepRepairRunIdOf({
    orgId: input.orgId,
    threadId: state.threadId,
    repairAttempt: repairAttempts + 1,
  });
  const context: RepairContext = {
    deps,
    input,
    state,
    rawText,
    validation,
    repairAttempts,
    repairRunId,
  };
  if (repairAttempts >= MAX_STRUCTURED_OUTPUT_REPAIR_ATTEMPTS) {
    return exhaustedRepairState(context);
  }
  const lifecycle = await deps.executor.lifecycle(input.orgId);
  const existing = await existingRepairOutcome(context, await lifecycle.get(repairRunId));
  if (existing !== undefined) {
    return existing;
  }
  const info = await resolveThreadInfo(deps, input, state);
  if (info.agentId === undefined) {
    return state;
  }
  return await startRepairRun(context, { ...info, agentId: info.agentId });
}
