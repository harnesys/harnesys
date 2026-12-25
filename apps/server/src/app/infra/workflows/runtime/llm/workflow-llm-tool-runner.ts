import type {
  WorkflowToolCallOutcome,
  WorkflowToolExecutorPort,
} from '../../../../domain/workflow/run/workflow-integration.port.ts';
import {
  WorkflowLlmStepError,
  type WorkflowLlmStepRequest,
} from '../../../../domain/workflow/run/workflow-llm.port.ts';
import { errorMessage } from './workflow-llm-errors.ts';
import { emitLlmTrace } from './workflow-llm-trace.ts';

const DEFAULT_TOOL_TIMEOUT_MS = 30_000;

function toolOutcomeError(outcome: WorkflowToolCallOutcome, toolName: string): string {
  if (outcome.status === 'timeout') {
    return `tool "${toolName}" timed out`;
  }
  if (outcome.status === 'cancelled') {
    return outcome.reason ?? `tool "${toolName}" was cancelled`;
  }
  if (outcome.status === 'ok') {
    return '';
  }
  return outcome.message;
}

export async function runLlmTool(input: {
  request: WorkflowLlmStepRequest;
  tools: WorkflowToolExecutorPort;
  call: { name: string; args: unknown; id: string };
  callIndex: number;
  signal: AbortSignal | undefined;
}): Promise<string> {
  const { request, call, callIndex, signal } = input;
  signal?.throwIfAborted();
  const startedAt = new Date().toISOString();
  const startedAtMs = Date.now();
  const base = {
    pathKey: request.pathKey,
    nodeId: request.nodeId,
    attempt: request.attempt,
    callIndex,
    toolCallId: call.id,
    name: call.name,
    input: call.args,
    startedAt,
  };
  await emitLlmTrace(request, { type: 'llm.tool_call.started', payload: base });
  let outcome: WorkflowToolCallOutcome;
  try {
    outcome = await input.tools.execute({
      orgId: request.orgId,
      runId: request.runId,
      stepPathKey: request.pathKey,
      attempt: request.attempt,
      name: call.name,
      input: call.args,
      timeoutMs: DEFAULT_TOOL_TIMEOUT_MS,
      ...(request.actor === undefined ? {} : { actor: request.actor }),
      ...(request.threadId === undefined ? {} : { threadId: request.threadId }),
    });
  } catch (error) {
    await emitLlmTrace(request, {
      type: 'llm.tool_call.completed',
      payload: {
        ...base,
        status: 'failed',
        error: errorMessage(error),
        durationMs: Math.max(0, Date.now() - startedAtMs),
      },
    });
    throw error;
  }
  const durationMs = Math.max(0, Date.now() - startedAtMs);
  if (outcome.status === 'ok') {
    await emitLlmTrace(request, {
      type: 'llm.tool_call.completed',
      payload: {
        ...base,
        status: 'completed',
        output: outcome.output,
        error: null,
        durationMs,
      },
    });
    return JSON.stringify(outcome.output ?? null);
  }
  const error = toolOutcomeError(outcome, call.name);
  await emitLlmTrace(request, {
    type: 'llm.tool_call.completed',
    payload: { ...base, status: 'failed', error, durationMs },
  });
  if (outcome.status === 'cancelled') {
    throw new WorkflowLlmStepError(
      'llm_failed',
      outcome.reason ?? `tool "${call.name}" was cancelled`,
      { nodeId: request.nodeId, tool: call.name },
    );
  }
  if (outcome.status === 'failed' && outcome.details?.code === 'permission_denied') {
    throw new WorkflowLlmStepError('permission_denied', outcome.message, {
      nodeId: request.nodeId,
      tool: call.name,
      ...outcome.details,
    });
  }
  return JSON.stringify({ error });
}

export async function emitUnexecutedLlmTools(input: {
  request: WorkflowLlmStepRequest;
  calls: ReadonlyArray<{ name: string; args: unknown; id: string }>;
  callIndex: number;
  reason: string;
}): Promise<void> {
  const startedAt = new Date().toISOString();
  for (const call of input.calls) {
    await emitLlmTrace(input.request, {
      type: 'llm.tool_call.completed',
      payload: {
        pathKey: input.request.pathKey,
        nodeId: input.request.nodeId,
        attempt: input.request.attempt,
        callIndex: input.callIndex,
        toolCallId: call.id,
        name: call.name,
        input: call.args,
        startedAt,
        status: 'skipped',
        error: input.reason,
        durationMs: 0,
      },
    });
  }
}
