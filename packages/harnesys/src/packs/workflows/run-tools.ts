import {
  ControlWorkflowRunBodySchema,
  type GetWorkflowRunResponse,
  RetryWorkflowRunBodySchema,
  RetryWorkflowStepBodySchema,
  type StartWorkflowRunBody,
  StartWorkflowRunBodySchema,
  WorkflowIdempotencyKeySchema,
  WorkflowPathKeySchema,
} from '@harnesys/contracts';
import { z } from 'zod';
import type { CapabilityScope } from '../../domain/pack.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import type { WorkflowToolsDeps } from './definition-tools.ts';
import { runWorkflowGuard } from './errors.ts';
import {
  CONTROL_WORKFLOW_ACTIONS,
  CONTROL_WORKFLOW_INPUT,
  EVENTS_WORKFLOW_INPUT,
  RUN_WORKFLOW_INPUT,
  STATUS_WORKFLOW_INPUT,
  STEP_RETRY_WORKFLOW_INPUT,
  WORKFLOW_STATUS_INCLUDES,
} from './schemas.ts';
import { invalidWorkflowInput } from './tool-input.ts';
import {
  WORKFLOW_STATUS_TOOL,
  withWorkflowEventsPoll,
  withWorkflowStatusPoll,
} from './workflow-poll.ts';

const RUN_ID_INPUT = z.object({ runId: z.string().uuid() });

const STATUS_INPUT = RUN_ID_INPUT.extend({
  include: z.array(z.enum(WORKFLOW_STATUS_INCLUDES)).optional(),
  stepOffset: z.number().int().min(0).optional(),
  stepLimit: z.number().int().min(1).max(500).optional(),
}).strict();

const EVENTS_INPUT = RUN_ID_INPUT.extend({
  fromSeq: z.number().int().min(0).optional(),
  limit: z.number().int().min(1).max(500).optional(),
});

const CONTROL_INPUT = RUN_ID_INPUT.extend({
  action: z.enum(CONTROL_WORKFLOW_ACTIONS),
  reason: z.string().trim().min(1).max(500).optional(),
  stepPathKey: WorkflowPathKeySchema.optional(),
  input: z.unknown().optional(),
  idempotencyKey: WorkflowIdempotencyKeySchema.optional(),
});

const STEP_RETRY_TARGET_INPUT = RUN_ID_INPUT.extend({
  stepPathKey: WorkflowPathKeySchema,
});

const RUN_INPUT = StartWorkflowRunBodySchema.omit({ origin: true, originRef: true }).strict();

type ControlInput = z.infer<typeof CONTROL_INPUT>;

function retryOnlyFieldError(input: ControlInput) {
  if (
    input.stepPathKey === undefined &&
    input.input === undefined &&
    input.idempotencyKey === undefined
  ) {
    return undefined;
  }
  return {
    error:
      'workflow_input_invalid: stepPathKey, input and idempotencyKey are only valid with action "retry"',
    code: 'workflow_input_invalid',
    action: 'Remove those fields or use action "retry".',
  };
}

async function retryControl(deps: WorkflowToolsDeps, scope: CapabilityScope, input: ControlInput) {
  const body = RetryWorkflowRunBodySchema.safeParse({
    ...(input.stepPathKey === undefined ? {} : { stepPathKey: input.stepPathKey }),
    ...(input.input === undefined ? {} : { input: input.input }),
    ...(input.idempotencyKey === undefined ? {} : { idempotencyKey: input.idempotencyKey }),
    ...(input.reason === undefined ? {} : { reason: input.reason }),
  });
  if (!body.success) {
    return invalidWorkflowInput('workflow_control', body.error.issues);
  }
  return await deps.port.retryRun(scope, input.runId, body.data);
}

async function executeWorkflowControl(deps: WorkflowToolsDeps, raw: unknown) {
  const scope = deps.resolveScope();
  const parsed = CONTROL_INPUT.safeParse(raw ?? {});
  if (!parsed.success) {
    return invalidWorkflowInput('workflow_control', parsed.error.issues);
  }
  const input = parsed.data;
  if (input.action === 'retry') {
    return retryControl(deps, scope, input);
  }
  const fieldError = retryOnlyFieldError(input);
  if (fieldError !== undefined) {
    return fieldError;
  }
  const body = ControlWorkflowRunBodySchema.safeParse({
    action: input.action,
    ...(input.reason === undefined ? {} : { reason: input.reason }),
  });
  if (!body.success) {
    return invalidWorkflowInput('workflow_control', body.error.issues);
  }
  return await deps.port.controlRun(scope, input.runId, body.data);
}

type StatusInclude = (typeof WORKFLOW_STATUS_INCLUDES)[number];
function projectRunStatus(
  result: GetWorkflowRunResponse,
  include: readonly StatusInclude[] | undefined,
  stepOffset: number | undefined,
  stepLimit: number | undefined,
) {
  const hasStepParams = stepOffset !== undefined || stepLimit !== undefined;
  const selected = include === undefined ? undefined : [...new Set(include)];
  const out: Record<string, unknown> =
    selected === undefined
      ? { ...result }
      : Object.fromEntries(
          selected.filter((key) => key in result).map((key) => [key, result[key]]),
        );
  if (hasStepParams && (selected === undefined || selected.includes('steps'))) {
    const total = result.steps.length;
    const offset = stepOffset ?? 0;
    const sliced =
      stepLimit === undefined
        ? result.steps.slice(offset)
        : result.steps.slice(offset, offset + stepLimit);
    out.steps = sliced;
    out.stepsTotal = total;
    out.stepsCount = sliced.length;
    out.stepsOffset = offset;
    if (offset + sliced.length < total) {
      out.nextStepOffset = offset + sliced.length;
    }
  }
  return out;
}

export function createWorkflowRunTools(deps: WorkflowToolsDeps): ToolDefinition[] {
  return [
    tool('workflow_run', {
      group: 'workflows',
      description:
        'Start a workflow run asynchronously from this thread. Input { workflowId, versionId?, inputs?, budget?, idempotencyKey?, confirm? }: versionId pins an immutable version, omitted runs the active published version (fails version_not_published until workflow_publish); inputs must satisfy the workflow inputSchema from workflow_get; budget caps agent calls/steps/tokens/cost/deadline with onExhaustion ask|error|close; origin and originRef are set by the host. Returns { run } immediately without waiting. When started from a thread, a settle report is posted back and wakes the calling agent at terminal status — do NOT poll workflow_status in a loop (unchanged active snapshots return poll_loop_denied); continue independent work or end your turn. Steer with workflow_control and workflow_step_retry. Pass idempotencyKey when retrying the call to avoid duplicate runs. Pass confirm=true ONLY after the user explicitly confirmed a preflight-driven run: without confirm the call is refused with confirmation_required (details carry confirmationRequired, steps, agentCalls, scripts and warnings — show them, ask for explicit confirmation, then retry with confirm:true and the same idempotencyKey) or policy_denied (org/agent policy; never loop-retry). Errors: workflow_not_found, version_not_published (call workflow_publish first), workflow_input_invalid (inputs do not match inputSchema), validation_error (preflight warnings such as vault_secret_missing or decision_box_unsupported), limit_max_items, limit_max_agent_calls, limit_max_concurrent_agents, budget_max_*, confirmation_required, policy_denied. Load the workflow-authoring skill (references/tools.md) for details, error codes and examples.',
      input: RUN_WORKFLOW_INPUT,
      sideEffect: 'write',
      execute: (raw) =>
        runWorkflowGuard(async () => {
          const scope = deps.resolveScope();
          const parsed = RUN_INPUT.safeParse(raw ?? {});
          if (!parsed.success) {
            return invalidWorkflowInput('workflow_run', parsed.error.issues);
          }
          const body: StartWorkflowRunBody = {
            ...parsed.data,
            origin: 'thread',
            originRef: {
              threadId: scope.threadId,
              ...(scope.agentId.length > 0 ? { agentId: scope.agentId } : {}),
            },
          };
          return await deps.port.startRun(scope, body);
        }),
    }),
    tool('workflow_status', {
      group: 'workflows',
      description:
        'Read one workflow run as a one-shot diagnostic snapshot, NOT a wait API. Do not loop on workflow_status to wait for completion: repeated calls for an active run whose status, steps and humanTasks have not changed return poll_loop_denied; do other work or end your turn — a run started from this thread posts a settle report that wakes the calling agent. Returns { run, steps, failedSteps, humanTasks, amendments, artifacts }: run carries status, outcome, verdict, inputs, outputs, usage, budget, stopReason, errorCode/error, waitingReason and timestamps; steps are ordered by startedAt with pathKey (use it for workflow_step_retry and workflow_events), status, output, error, attempts[] and for llm steps llmTrace {modelCallCount, toolCallCount, llmCalls[], toolCalls[]} (also copied onto each llm attempt with its own trace); the same timeline is in workflow_events (llm.call.started/completed, llm.tool_call.started/completed events keyed by pathKey and attempt); failedSteps lists failed/indeterminate steps including failures handled by error edges; humanTasks are durable human gates to answer in the Inbox/run UI or human-task API, not with workflow tools. Optional include (run, steps, failedSteps, humanTasks, amendments, artifacts) projects top-level keys; omitted include returns the full payload. stepOffset (>=0, default 0) and stepLimit (1..500) paginate steps and add stepsTotal, stepsCount, stepsOffset and nextStepOffset; they require steps included or include omitted (workflow_input_invalid otherwise). Errors: workflow_run_not_found, poll_loop_denied, workflow_input_invalid. Load the workflow-authoring skill (references/tools.md) for field details.',
      input: STATUS_WORKFLOW_INPUT,
      sideEffect: 'read',
      execute: (raw) =>
        runWorkflowGuard(async () => {
          const parsed = STATUS_INPUT.safeParse(raw ?? {});
          if (!parsed.success) {
            return invalidWorkflowInput('workflow_status', parsed.error.issues);
          }
          const { runId, include, stepOffset, stepLimit } = parsed.data;
          const hasStepParams = stepOffset !== undefined || stepLimit !== undefined;
          if (include !== undefined && hasStepParams && !include.includes('steps')) {
            return invalidWorkflowInput('workflow_status', [
              {
                path: ['include'],
                message: 'stepOffset and stepLimit require "steps" in include',
              },
            ]);
          }
          const result = await deps.port.getRun(deps.resolveScope(), runId);
          const output =
            include === undefined && !hasStepParams
              ? result
              : projectRunStatus(result, include, stepOffset, stepLimit);
          return withWorkflowStatusPoll(output, result);
        }),
    }),
    tool('workflow_events', {
      group: 'workflows',
      description:
        'Read the durable event journal (workflow_events) of one run in seq order. One-shot diagnostic/diagnosis read, NOT a wait API: repeated calls for the same runId and fromSeq whose events and latestSeq have not changed return poll_loop_denied; do not poll it in a loop. Input { runId, fromSeq?, limit? }: fromSeq returns events with seq > fromSeq (omit or 0 for the beginning; pass the previous nextFromSeq to continue without gaps); limit is 1..500 (default 100). Returns { runId, events, latestSeq, nextFromSeq } where each event is { id, runId, seq, type, payload, createdAt }. Event types: run.queued/started/status/paused/resumed/stopped/recovered/settled/error, step.queued/started/waiting/succeeded/failed/skipped/cancelled/indeterminate, attempt.started/succeeded/failed/retrying, llm.call.started/completed, llm.tool_call.started/completed, human.requested/responded/expired/cancelled, artifact.created, amendment.created. llm events carry pathKey, nodeId, attempt, callIndex and (for calls) model/startedAt/status/finishReason/text/reasoning/error/durationMs/usage/toolCallCount or (for tool calls) toolCallId/name/input/output/error/status/durationMs — use them to inspect every model and tool call of an llm step. Use for debugging what happened or why a step failed; current state is workflow_status. Errors: workflow_run_not_found, poll_loop_denied, workflow_input_invalid.',
      input: EVENTS_WORKFLOW_INPUT,
      sideEffect: 'read',
      execute: (raw) =>
        runWorkflowGuard(async () => {
          const parsed = EVENTS_INPUT.safeParse(raw ?? {});
          if (!parsed.success) {
            return invalidWorkflowInput('workflow_events', parsed.error.issues);
          }
          const { runId, fromSeq, limit } = parsed.data;
          const result = await deps.port.listRunEvents(deps.resolveScope(), runId, {
            ...(fromSeq === undefined ? {} : { fromSeq }),
            ...(limit === undefined ? {} : { limit }),
          });
          return withWorkflowEventsPoll(result, fromSeq ?? 0);
        }),
    }),
    tool('workflow_control', {
      group: 'workflows',
      description:
        'Steer a workflow run with action pause|resume|stop|cancel|soft-stop|retry. pause stops scheduling new steps while active steps reach a safe point; a paused run (including waiting timer/human/subflow runs) is frozen by the ticker/recovery, keeps its waitingReason and does not settle; resume emits run.resumed and continues a paused run (first tick restores the wait or finishes an expired timer); stop and cancel cascade-cancel steps/scripts/agent runs (stop = normal user stop, cancel = explicit cancellation, soft-stop = lets an active executing step finish before cancelling and cancels queued/waiting/paused runs immediately); retry starts a new attempt for failed/indeterminate/cancelled work of the run (optional stepPathKey narrows to one step, optional input replaces the input, idempotencyKey is required by policy for effectful/indeterminate work — effects are never auto-retried). reason is recorded in the journal (1..500 chars). stepPathKey/input/idempotencyKey are accepted only with action "retry" and rejected for other actions. Returns { run }. Read workflow_status first; action must fit the current status (e.g. no pause on a terminal run). Errors: workflow_run_not_found, workflow_invalid_state, workflow_conflict (concurrent control/amendment), workflow_idempotency_required, policy_denied, workflow_input_invalid.',
      input: CONTROL_WORKFLOW_INPUT,
      sideEffect: 'write',
      execute: (raw, ctx) =>
        runWorkflowGuard(async () => {
          const output = await executeWorkflowControl(deps, raw);
          const runId = (raw as { runId?: unknown } | null)?.runId;
          if (typeof runId === 'string') {
            ctx.pollGuard?.reset(WORKFLOW_STATUS_TOOL, runId);
          }
          return output;
        }),
    }),
    tool('workflow_step_retry', {
      group: 'workflows',
      description:
        'Retry one workflow step by runId and stepPathKey (pathKey from workflow_status steps[], e.g. root/agent:verify or root/foreach:audit[12]/agent:verify). Input: runId, stepPathKey, optional input (replacement step input; omit to reuse the recorded input), idempotencyKey (explicit key required by policy for effectful/indeterminate steps; effects are never auto-retried), restart (true restarts an active live attempt of a non-terminal run as a new attempt while keeping the journal; completed steps and finished runs cannot be restarted), reason (1..500 chars). Completed steps are never retried or rerun; changed input invalidates the step and its descendants. Returns { step, run } as an immediate pre-execution snapshot: the run is normally queued with settledAt null because execution is asynchronous. Do not treat that snapshot as the retry result; read workflow_status with the runId (or workflow_events) to observe the retried step/run reach a terminal state. Errors: workflow_run_not_found, workflow_step_not_found (read steps in workflow_status for exact pathKey), workflow_step_not_retryable (step is not failed/indeterminate/cancelled, or restart=true targets a completed/non-active step or a finished run), workflow_idempotency_required, workflow_conflict, policy_denied, workflow_input_invalid.',
      input: STEP_RETRY_WORKFLOW_INPUT,
      sideEffect: 'write',
      execute: (raw, ctx) =>
        runWorkflowGuard(async () => {
          const target = STEP_RETRY_TARGET_INPUT.safeParse(raw ?? {});
          if (!target.success) {
            return invalidWorkflowInput('workflow_step_retry', target.error.issues);
          }
          const rest = { ...((raw ?? {}) as Record<string, unknown>) };
          delete rest.runId;
          delete rest.stepPathKey;
          const body = RetryWorkflowStepBodySchema.safeParse(rest);
          if (!body.success) {
            return invalidWorkflowInput('workflow_step_retry', body.error.issues);
          }
          const output = await deps.port.retryStep(
            deps.resolveScope(),
            target.data.runId,
            target.data.stepPathKey,
            body.data,
          );
          ctx.pollGuard?.reset(WORKFLOW_STATUS_TOOL, target.data.runId);
          return output;
        }),
    }),
  ];
}
