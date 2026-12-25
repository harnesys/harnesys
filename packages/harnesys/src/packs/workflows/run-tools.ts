import {
  ControlWorkflowRunBodySchema,
  type GetWorkflowRunResponse,
  RetryWorkflowRunBodySchema,
  RetryWorkflowStepBodySchema,
  type StartWorkflowRunBody,
  StartWorkflowRunBodySchema,
} from '@harnesys/contracts';
import { z } from 'zod';
import type { CapabilityScope } from '../../domain/pack.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import type { WorkflowToolsDeps } from './definition-tools.ts';
import { runWorkflowGuard, type WorkflowToolErrorResult } from './errors.ts';
import {
  CONTROL_WORKFLOW_ACTIONS,
  RUN_WORKFLOW_INPUT,
  WORKFLOW_RUN_ADMIN_ACTIONS,
  WORKFLOW_RUN_ADMIN_INPUT,
  WORKFLOW_RUN_ADMIN_SCHEMA,
  WORKFLOW_STATUS_INCLUDES,
} from './schemas.ts';
import { invalidWorkflowInput } from './tool-input.ts';
import {
  WORKFLOW_RUN_ADMIN_TOOL,
  withWorkflowEventsPoll,
  withWorkflowStatusPoll,
} from './workflow-poll.ts';

const RUN_INPUT = StartWorkflowRunBodySchema.omit({ origin: true, originRef: true }).strict();

type AdminAction = (typeof WORKFLOW_RUN_ADMIN_ACTIONS)[number];
type ControlAction = (typeof CONTROL_WORKFLOW_ACTIONS)[number];
type RunAdminInput = z.infer<typeof WORKFLOW_RUN_ADMIN_SCHEMA>;

const FIELD_ACTIONS: Record<string, readonly AdminAction[]> = {
  runId: WORKFLOW_RUN_ADMIN_ACTIONS,
  include: ['status'],
  stepOffset: ['status'],
  stepLimit: ['status'],
  fromSeq: ['events'],
  limit: ['events'],
  restart: ['step_retry'],
  reason: [...CONTROL_WORKFLOW_ACTIONS, 'step_retry'],
  stepPathKey: ['retry', 'step_retry'],
  input: ['retry', 'step_retry'],
  idempotencyKey: ['retry', 'step_retry'],
};

function shown(value: unknown): string {
  return JSON.stringify(value) ?? String(value);
}

function rawObjectOf(raw: unknown): Record<string, unknown> {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

function actionOf(raw: unknown): unknown {
  return rawObjectOf(raw).action;
}

function isAdminAction(value: unknown): value is AdminAction {
  return (
    typeof value === 'string' && (WORKFLOW_RUN_ADMIN_ACTIONS as readonly string[]).includes(value)
  );
}

function isReadAdminAction(action: unknown): boolean {
  return action === 'status' || action === 'events';
}

function unknownAdminAction(action: unknown): WorkflowToolErrorResult {
  return invalidWorkflowInput(WORKFLOW_RUN_ADMIN_TOOL, [
    {
      path: ['action'],
      message: `unknown action: ${shown(action)}; valid actions: ${WORKFLOW_RUN_ADMIN_ACTIONS.join(', ')}. Use action "status" for a run snapshot, "events" for the journal, pause/resume/stop/cancel/soft-stop/retry to steer the run, or "step_retry" with stepPathKey.`,
    },
  ]);
}

function unexpectedAdminFields(
  action: AdminAction,
  raw: Record<string, unknown>,
): WorkflowToolErrorResult | undefined {
  const issues: Array<{ path: string[]; message: string }> = [];
  for (const key of Object.keys(raw)) {
    if (key === 'action') {
      continue;
    }
    const allowedActions = FIELD_ACTIONS[key];
    if (allowedActions === undefined || allowedActions.includes(action)) {
      continue;
    }
    const allowed = allowedActions.map((entry) => `"${entry}"`).join(' or ');
    issues.push({ path: [key], message: `${key} is only valid with action ${allowed}` });
  }
  return issues.length === 0 ? undefined : invalidWorkflowInput(WORKFLOW_RUN_ADMIN_TOOL, issues);
}

async function retryControl(deps: WorkflowToolsDeps, scope: CapabilityScope, input: RunAdminInput) {
  const body = RetryWorkflowRunBodySchema.safeParse({
    ...(input.stepPathKey === undefined ? {} : { stepPathKey: input.stepPathKey }),
    ...(input.input === undefined ? {} : { input: input.input }),
    ...(input.idempotencyKey === undefined ? {} : { idempotencyKey: input.idempotencyKey }),
    ...(input.reason === undefined ? {} : { reason: input.reason }),
  });
  if (!body.success) {
    return invalidWorkflowInput(WORKFLOW_RUN_ADMIN_TOOL, body.error.issues);
  }
  return await deps.port.retryRun(scope, input.runId, body.data);
}

async function executeControl(
  deps: WorkflowToolsDeps,
  input: RunAdminInput,
  action: ControlAction,
) {
  const scope = deps.resolveScope();
  if (action === 'retry') {
    return retryControl(deps, scope, input);
  }
  const body = ControlWorkflowRunBodySchema.safeParse({
    action,
    ...(input.reason === undefined ? {} : { reason: input.reason }),
  });
  if (!body.success) {
    return invalidWorkflowInput(WORKFLOW_RUN_ADMIN_TOOL, body.error.issues);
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

async function executeStatus(deps: WorkflowToolsDeps, input: RunAdminInput) {
  const { runId, include, stepOffset, stepLimit } = input;
  const hasStepParams = stepOffset !== undefined || stepLimit !== undefined;
  if (include !== undefined && hasStepParams && !include.includes('steps')) {
    return invalidWorkflowInput(WORKFLOW_RUN_ADMIN_TOOL, [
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
}

async function executeEvents(deps: WorkflowToolsDeps, input: RunAdminInput) {
  const { runId, fromSeq, limit } = input;
  const result = await deps.port.listRunEvents(deps.resolveScope(), runId, {
    ...(fromSeq === undefined ? {} : { fromSeq }),
    ...(limit === undefined ? {} : { limit }),
  });
  return withWorkflowEventsPoll(result, fromSeq ?? 0);
}

async function executeStepRetry(deps: WorkflowToolsDeps, input: RunAdminInput) {
  if (input.stepPathKey === undefined) {
    return invalidWorkflowInput(WORKFLOW_RUN_ADMIN_TOOL, [
      { path: ['stepPathKey'], message: 'stepPathKey is required with action "step_retry"' },
    ]);
  }
  const body = RetryWorkflowStepBodySchema.safeParse({
    ...(input.input === undefined ? {} : { input: input.input }),
    ...(input.idempotencyKey === undefined ? {} : { idempotencyKey: input.idempotencyKey }),
    ...(input.restart === undefined ? {} : { restart: input.restart }),
    ...(input.reason === undefined ? {} : { reason: input.reason }),
  });
  if (!body.success) {
    return invalidWorkflowInput(WORKFLOW_RUN_ADMIN_TOOL, body.error.issues);
  }
  return await deps.port.retryStep(deps.resolveScope(), input.runId, input.stepPathKey, body.data);
}

function validateAdminCall(
  raw: unknown,
): { error: WorkflowToolErrorResult } | { input: RunAdminInput } {
  const rawObject = rawObjectOf(raw);
  const action = rawObject.action;
  if (!isAdminAction(action)) {
    return { error: unknownAdminAction(action) };
  }
  const parsed = WORKFLOW_RUN_ADMIN_SCHEMA.safeParse(raw ?? {});
  if (!parsed.success) {
    return { error: invalidWorkflowInput(WORKFLOW_RUN_ADMIN_TOOL, parsed.error.issues) };
  }
  const fieldError = unexpectedAdminFields(parsed.data.action, rawObject);
  if (fieldError !== undefined) {
    return { error: fieldError };
  }
  return { input: parsed.data };
}

async function dispatchAdmin(
  deps: WorkflowToolsDeps,
  input: RunAdminInput,
  ctx: { pollGuard?: { reset(tool: string, target?: string): void } },
): Promise<unknown> {
  if (input.action === 'status') {
    return await executeStatus(deps, input);
  }
  if (input.action === 'events') {
    return await executeEvents(deps, input);
  }
  if (input.action === 'step_retry') {
    const output = await executeStepRetry(deps, input);
    ctx.pollGuard?.reset(WORKFLOW_RUN_ADMIN_TOOL, input.runId);
    return output;
  }
  const output = await executeControl(deps, input, input.action);
  ctx.pollGuard?.reset(WORKFLOW_RUN_ADMIN_TOOL, input.runId);
  return output;
}

export function createWorkflowRunTools(deps: WorkflowToolsDeps): ToolDefinition[] {
  return [
    tool('workflow_run', {
      group: 'workflows',
      description:
        'Start a workflow run asynchronously from this thread. Input { workflowId, versionId?, inputs?, budget?, idempotencyKey?, confirm? }: versionId pins an immutable version, omitted runs the active published version (fails version_not_published until workflow_def action "publish"); inputs must satisfy the workflow inputSchema from workflow_def action "get"; budget caps agent calls/steps/tokens/cost/deadline with onExhaustion ask|error|close; origin and originRef are set by the host. Returns { run } immediately without waiting. When started from a thread, a settle report is posted back and wakes the calling agent at terminal status — do NOT poll workflow_run_admin action "status" in a loop (unchanged active snapshots return poll_loop_denied); continue independent work or end your turn. Steer with workflow_run_admin actions pause/resume/stop/cancel/soft-stop/retry and action "step_retry". Pass idempotencyKey when retrying the call to avoid duplicate runs. Pass confirm=true ONLY after the user explicitly confirmed a preflight-driven run: without confirm the call is refused with confirmation_required (details carry confirmationRequired, steps, agentCalls, scripts and warnings — show them, ask for explicit confirmation, then retry with confirm:true and the same idempotencyKey) or policy_denied (org/agent policy; never loop-retry). Errors: workflow_not_found, version_not_published (call workflow_def action "publish" first), workflow_input_invalid (inputs do not match inputSchema), validation_error (preflight warnings such as vault_secret_missing or decision_box_unsupported), limit_max_items, limit_max_agent_calls, limit_max_concurrent_agents, budget_max_*, confirmation_required, policy_denied. Load the workflow-authoring skill (references/tools.md) for details, error codes and examples.',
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
    tool(WORKFLOW_RUN_ADMIN_TOOL, {
      group: 'workflows',
      description:
        'Read or steer one workflow run by action (flat schema: action + runId + action-specific fields). ' +
        'action "status" (read): one-shot diagnostic snapshot, NOT a wait API — do not loop on it: repeated calls for an active run whose status, steps and humanTasks have not changed return poll_loop_denied; do other work or end your turn (a run started from this thread posts a settle report that wakes the calling agent). Optional include (run, steps, failedSteps, humanTasks, amendments, artifacts) projects top-level keys (omitted returns the full payload); stepOffset (>=0, default 0) and stepLimit (1..500) paginate steps and add stepsTotal, stepsCount, stepsOffset, nextStepOffset (require steps included or include omitted). Returns { run, steps, failedSteps, humanTasks, amendments, artifacts }; steps carry pathKey, status, output, error, attempts[] and for llm steps llmTrace; run carries status, outcome, verdict, inputs, outputs, usage, budget, stopReason, errorCode/error, waitingReason and timestamps; humanTasks are durable human gates answered in the Inbox/run UI, not with workflow tools. ' +
        'action "events" (read): durable event journal (workflow_events) of one run in seq order; fromSeq returns events with seq > fromSeq (omit or 0 for the beginning; pass previous nextFromSeq to continue without gaps), limit 1..500 (default 100). Repeated reads with the same runId/fromSeq and unchanged latestSeq return poll_loop_denied. Returns { runId, events, latestSeq, nextFromSeq }; events are { id, runId, seq, type, payload, createdAt } including run.*, step.*, attempt.*, llm.call.*, llm.tool_call.*, human.*, artifact.created, amendment.created; llm events carry the full model/tool-call timeline keyed by pathKey and attempt. ' +
        'actions "pause"|"resume"|"stop"|"cancel"|"soft-stop"|"retry" (write): steer the run. pause stops scheduling new steps and freezes a paused run (including waiting timer/human/subflow runs); resume continues a paused run; stop/cancel cascade-cancel steps/scripts/agent runs (soft-stop lets an active executing step finish first); retry starts a new attempt for failed/indeterminate/cancelled work. reason is recorded in the journal (1..500 chars). stepPathKey/input/idempotencyKey are accepted only with action "retry" (effects are never auto-retried; idempotencyKey is required by policy for effectful/indeterminate work). Returns { run }; read action "status" first and match the current status. ' +
        'action "step_retry" (write): retry one step by runId and stepPathKey (from action "status" steps[], e.g. root/agent:verify or root/foreach:audit[12]/agent:verify), with optional input (replacement step input; omit to reuse recorded input), idempotencyKey (explicit key required by policy for effectful/indeterminate steps), restart (true restarts an active live attempt of a non-terminal run as a new attempt; completed steps and finished runs cannot be restarted) and reason (1..500 chars). Completed steps are never retried or rerun; changed input invalidates the step and its descendants. Returns { step, run } as an immediate pre-execution snapshot (run is normally queued with settledAt null); read action "status" or action "events" to observe the terminal state. ' +
        'Unknown action returns workflow_input_invalid naming the valid actions. Errors: workflow_run_not_found, workflow_step_not_found, workflow_step_not_retryable, workflow_invalid_state, workflow_conflict, workflow_idempotency_required, poll_loop_denied, policy_denied, workflow_input_invalid. Load the workflow-authoring skill (references/tools.md) for field details.',
      input: WORKFLOW_RUN_ADMIN_INPUT,
      sideEffect: 'write',
      sideEffectFor: (input) => (isReadAdminAction(actionOf(input)) ? 'read' : 'write'),
      execute: (raw, ctx) =>
        runWorkflowGuard(async () => {
          const validated = validateAdminCall(raw);
          if ('error' in validated) {
            return validated.error;
          }
          return await dispatchAdmin(deps, validated.input, ctx);
        }),
    }),
  ];
}
