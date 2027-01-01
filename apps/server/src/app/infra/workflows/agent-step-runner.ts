import type { AcceptedRunResponse } from '@harnesys/contracts';
import { RUN_TERMINAL_STATUSES } from 'harnesys';
import type { SendThreadRunRequest } from '../../application/threads/send-thread-run.use-case.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { admitAgentStep, ensureWorkflowHiddenThread } from './agent-step-runner.admission.ts';
import {
  EMPTY_USAGE,
  errorCodeOf,
  errorMessageOf,
  promptWithSchema,
  workflowAgentStepRunIdOf,
  workflowAgentStepThreadIdOf,
} from './agent-step-runner.helpers.ts';
import { inspectAgentStep } from './agent-step-runner.inspect.ts';
import { repairInvalidStructuredOutput } from './agent-step-runner.repair.ts';
import type {
  WorkflowAgentStepCancelInput,
  WorkflowAgentStepError,
  WorkflowAgentStepInspectInput,
  WorkflowAgentStepRunnerDeps,
  WorkflowAgentStepStartOutcome,
  WorkflowAgentStepStartRequest,
  WorkflowAgentStepState,
} from './agent-step-runner.types.ts';

export type {
  WorkflowAgentStepCancelInput,
  WorkflowAgentStepCapabilities,
  WorkflowAgentStepError,
  WorkflowAgentStepInspectInput,
  WorkflowAgentStepInterrupt,
  WorkflowAgentStepRunnerDeps,
  WorkflowAgentStepStartOutcome,
  WorkflowAgentStepStartRequest,
  WorkflowAgentStepState,
  WorkflowAgentStepUsage,
} from './agent-step-runner.types.ts';
export { workflowAgentStepRunIdOf, workflowAgentStepThreadIdOf };

function failedState(
  threadId: string,
  runId: string,
  error: WorkflowAgentStepError,
): WorkflowAgentStepState {
  return { status: 'failed', threadId, runId, error, usage: { ...EMPTY_USAGE } };
}

function inspectInputOf(
  request: WorkflowAgentStepStartRequest,
  runId: string,
  threadId: string,
): WorkflowAgentStepInspectInput {
  return {
    orgId: request.orgId,
    runId,
    threadId,
    ...(request.outputSchema === undefined ? {} : { outputSchema: request.outputSchema }),
  };
}

function sendRequestOf(
  request: WorkflowAgentStepStartRequest,
  threadId: string,
  runId: string,
): SendThreadRunRequest {
  return {
    orgId: request.orgId,
    threadId,
    runId,
    attribution: {
      via: 'agent',
      ...(request.startedByUserId === undefined
        ? {}
        : { startedByUserId: request.startedByUserId }),
    },
    trigger: request.trigger ?? { kind: 'chat', id: threadId },
    body: {
      text: promptWithSchema(request.prompt, request.outputSchema),
      agentId: request.agentId,
      origin: 'workflow',
      ...(request.modeId === undefined ? {} : { mode: request.modeId }),
      ...(request.skills === undefined || request.skills.length === 0
        ? {}
        : { skills: request.skills }),
      // The hidden workflow thread carries workspaceRef at the thread layer.
      // Passing it again as a run-layer source ref would resolve to `cwd:'thread'`
      // for non-issue runs (see resolveEnvironment sourceCwdOf) and lose the root.
      ...(request.clientEventId === undefined ? {} : { clientEventId: request.clientEventId }),
    },
  };
}

async function acceptedStateOf(
  deps: WorkflowAgentStepRunnerDeps,
  request: WorkflowAgentStepStartRequest,
  accepted: AcceptedRunResponse,
  threadId: string,
  runId: string,
): Promise<WorkflowAgentStepState> {
  if (accepted.status === 'stored') {
    return failedState(threadId, runId, {
      code: 'workflow_step_start_rejected',
      message:
        accepted.message ??
        `workflow agent step run was stored instead of started (${accepted.reason})`,
      details: { reason: accepted.reason, threadId },
    });
  }
  if (accepted.status === 'waiting') {
    return {
      status: 'deferred',
      threadId,
      runId: accepted.runId,
      code: 'capacity_queued',
      reason: 'agent step run is waiting for placement/capacity',
      ...(accepted.waitingForProfileId === undefined
        ? {}
        : { details: { waitingForProfileId: accepted.waitingForProfileId } }),
      usage: { ...EMPTY_USAGE },
    };
  }
  return await inspectAgentStep(deps, inspectInputOf(request, accepted.runId, threadId));
}

/**
 * Runs one workflow agent-step attempt as an ordinary root-run in its own
 * hidden workflow thread. Uses the existing run engine, claim, placement and
 * cancellation paths; no in-memory spawn/map registry is involved.
 */
export class WorkflowAgentStepRunner {
  private readonly repairing = new Map<string, Promise<WorkflowAgentStepState>>();

  constructor(private readonly deps: WorkflowAgentStepRunnerDeps) {}

  idsOf(request: { orgId: string; workflowRunId: string; stepPathKey: string; attempt: number }): {
    threadId: string;
    runId: string;
  } {
    return {
      threadId: workflowAgentStepThreadIdOf(request),
      runId: workflowAgentStepRunIdOf(request),
    };
  }

  async start(request: WorkflowAgentStepStartRequest): Promise<WorkflowAgentStepStartOutcome> {
    const { threadId, runId } = this.idsOf(request);
    const result = (state: WorkflowAgentStepState): WorkflowAgentStepStartOutcome => ({
      threadId,
      runId,
      state,
    });
    const agent = await this.deps.agents.findById(request.orgId, request.agentId);
    if (agent === undefined) {
      return result(
        failedState(threadId, runId, {
          code: 'agent_not_found',
          message: `agent not found: ${request.agentId}`,
        }),
      );
    }
    const existingRun = await this.deps.executor
      .lifecycle(request.orgId)
      .then((lifecycle) => lifecycle.get(runId));
    if (existingRun !== null) {
      return result(await this.inspect(inspectInputOf(request, runId, threadId)));
    }
    const admission = await admitAgentStep(this.deps, request, agent, threadId, runId);
    if (admission !== null) {
      return result(admission);
    }
    const threadState = await this.createThreadState(request, agent, threadId, runId);
    if (threadState !== null) {
      return result(threadState);
    }
    return result(await this.sendAndResolve(request, threadId, runId));
  }

  private async createThreadState(
    request: WorkflowAgentStepStartRequest,
    agent: AgentRecord,
    threadId: string,
    runId: string,
  ): Promise<WorkflowAgentStepState | null> {
    try {
      await ensureWorkflowHiddenThread(this.deps, request, agent, threadId);
      return null;
    } catch (error) {
      return failedState(threadId, runId, {
        code: errorCodeOf(error) ?? 'workflow_thread_create_failed',
        message: errorMessageOf(error),
      });
    }
  }

  private async sendAndResolve(
    request: WorkflowAgentStepStartRequest,
    threadId: string,
    runId: string,
  ): Promise<WorkflowAgentStepState> {
    try {
      const sent = await this.deps.sendThreadRun.executeWithDeferral(
        sendRequestOf(request, threadId, runId),
        {},
      );
      return await acceptedStateOf(this.deps, request, sent.accepted, threadId, runId);
    } catch (error) {
      return failedState(threadId, runId, {
        code: errorCodeOf(error) || 'workflow_step_start_failed',
        message: errorMessageOf(error),
      });
    }
  }

  /** Reconcile a step attempt against the actual run status and events. */
  async inspect(input: WorkflowAgentStepInspectInput): Promise<WorkflowAgentStepState> {
    const state = await inspectAgentStep(this.deps, input);
    if (
      input.outputSchema === undefined ||
      state.status !== 'failed' ||
      state.error.code !== 'invalid_structured_output' ||
      state.threadId.length === 0
    ) {
      return state;
    }
    const key = `${input.orgId}:${state.threadId}`;
    const pending = this.repairing.get(key);
    if (pending !== undefined) {
      return await pending;
    }
    const repair = repairInvalidStructuredOutput(this.deps, input, state).finally(() => {
      this.repairing.delete(key);
    });
    this.repairing.set(key, repair);
    return await repair;
  }

  async cancel(input: WorkflowAgentStepCancelInput): Promise<boolean> {
    const lifecycle = await this.deps.executor.lifecycle(input.orgId);
    const active =
      input.threadId.length > 0 ? await lifecycle.activeByThread(input.threadId) : null;
    const targetRunId = active?.runId ?? input.runId;
    const record = await lifecycle.get(targetRunId);
    if (record === null || RUN_TERMINAL_STATUSES.has(record.status)) {
      return false;
    }
    const reason = input.reason ?? 'workflow step cancelled';
    if (this.deps.cancelRun !== undefined) {
      await this.deps.cancelRun.cancel(input.orgId, targetRunId, reason);
    } else {
      await this.deps.executor.cancel(input.orgId, targetRunId, reason);
    }
    return true;
  }

  async awaitResult(
    input: WorkflowAgentStepInspectInput,
    opts: { pollMs?: number; timeoutMs?: number; signal?: AbortSignal } = {},
  ): Promise<WorkflowAgentStepState> {
    const pollMs = opts.pollMs ?? 1_000;
    const deadline =
      opts.timeoutMs === undefined ? Number.POSITIVE_INFINITY : Date.now() + opts.timeoutMs;
    const sleep =
      this.deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    for (;;) {
      const state = await this.inspect(input);
      if (
        state.status === 'completed' ||
        state.status === 'failed' ||
        state.status === 'cancelled' ||
        state.status === 'needs_input' ||
        state.status === 'waiting'
      ) {
        return state;
      }
      if (opts.signal?.aborted || Date.now() >= deadline) {
        return state;
      }
      await sleep(pollMs);
    }
  }
}

export function createWorkflowAgentStepRunner(
  deps: WorkflowAgentStepRunnerDeps,
): WorkflowAgentStepRunner {
  return new WorkflowAgentStepRunner(deps);
}
