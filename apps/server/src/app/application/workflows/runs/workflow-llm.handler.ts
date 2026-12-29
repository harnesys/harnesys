import type { LlmNode, WorkflowErrorCode } from '@harnesys/contracts';
import { effectiveStepTimeoutMs, type WorkflowFailureKind } from 'harnesys';
import {
  type WorkflowLlmActor,
  WorkflowLlmStepError,
  type WorkflowLlmStepOutput,
  type WorkflowLlmStepPort,
  type WorkflowLlmStepRequest,
  type WorkflowLlmStepUsage,
} from '../../../domain/workflow/run/workflow-llm.port.ts';
import type { AttemptContext, AttemptOutcome } from './workflow-node-context.ts';

export interface LlmHandlerDeps {
  port: WorkflowLlmStepPort;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function failure(input: {
  ctx: AttemptContext;
  node: LlmNode;
  code: WorkflowErrorCode;
  message: string;
  details?: Record<string, unknown>;
  usage?: WorkflowLlmStepUsage;
}): AttemptOutcome {
  const { ctx, node, code, message, details = {}, usage } = input;
  let failureKind: WorkflowFailureKind = 'failed';
  if (code === 'llm_timeout') {
    failureKind = 'timeout';
  } else if (code === 'llm_invalid_output' || code === 'llm_truncated') {
    failureKind = 'invalid-output';
  }
  return {
    kind: 'failed',
    error: {
      code,
      message,
      nodeId: node.id,
      pathKey: ctx.pathKey,
      details,
    },
    failureKind,
    ...(usage === undefined
      ? {}
      : {
          usage: {
            costUsd: usage.cost ?? 0,
            tokens: usage.totalTokens ?? (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0),
            cacheReadTokens: usage.cacheReadTokens ?? 0,
            cacheWriteTokens: usage.cacheWriteTokens ?? 0,
          },
        }),
  };
}

function actorOf(ctx: AttemptContext): WorkflowLlmActor | undefined {
  const initiator = ctx.session.run.initiator;
  if (initiator === null) {
    return undefined;
  }
  return {
    kind: initiator.kind,
    id: initiator.id,
    ...(typeof initiator.agentId === 'string' && initiator.agentId.length > 0
      ? { agentId: initiator.agentId }
      : {}),
  };
}

function buildRequest(
  ctx: AttemptContext,
  node: LlmNode,
  prompt: string,
  timeoutMs: number | undefined,
): WorkflowLlmStepRequest {
  const actor = actorOf(ctx);
  const threadId = ctx.session.run.originRef?.threadId;
  return {
    orgId: ctx.session.run.orgId,
    runId: ctx.session.run.id,
    workflowRunId: ctx.session.run.id,
    nodeId: node.id,
    pathKey: ctx.pathKey,
    attempt: ctx.attempt.attempt,
    prompt,
    ...(node.model === undefined ? {} : { model: node.model }),
    ...(node.effort === undefined ? {} : { effort: node.effort }),
    ...(node.generation === undefined ? {} : { generation: node.generation }),
    ...(node.tools === undefined ? {} : { tools: node.tools }),
    ...(node.outputSchema === undefined ? {} : { outputSchema: node.outputSchema }),
    ...(node.maxToolSteps === undefined ? {} : { maxToolSteps: node.maxToolSteps }),
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
    ...(actor === undefined ? {} : { actor }),
    ...(threadId === undefined ? {} : { threadId }),
    onTrace: async (event) => {
      await ctx.record(event.type, event.payload);
    },
  };
}

function outputOf(raw: WorkflowLlmStepOutput) {
  const output = raw.structured !== undefined ? raw.structured : raw.text;
  const inputTokens = raw.usage.inputTokens ?? 0;
  const outputTokens = raw.usage.outputTokens ?? 0;
  return {
    output,
    usage: {
      costUsd: raw.usage.cost ?? 0,
      tokens: raw.usage.totalTokens ?? inputTokens + outputTokens,
      cacheReadTokens: raw.usage.cacheReadTokens ?? 0,
      cacheWriteTokens: raw.usage.cacheWriteTokens ?? 0,
    },
  };
}

function errorOutcome(
  ctx: AttemptContext,
  node: LlmNode,
  error: unknown,
  timeoutMs: number | undefined,
): AttemptOutcome {
  if (error instanceof WorkflowLlmStepError) {
    const details = { ...(error.details ?? {}) };
    if (error.code === 'llm_timeout') {
      return failure({
        ctx,
        node,
        code: 'llm_timeout',
        message: error.message,
        details: { ...details, ...(timeoutMs === undefined ? {} : { timeoutMs }) },
        usage: error.usage,
      });
    }
    if (error.code === 'permission_denied') {
      return failure({
        ctx,
        node,
        code: 'permission_denied',
        message: error.message,
        details,
        usage: error.usage,
      });
    }
    if (error.code === 'llm_truncated') {
      return failure({
        ctx,
        node,
        code: 'llm_truncated',
        message: error.message,
        details,
        usage: error.usage,
      });
    }
    return failure({
      ctx,
      node,
      code: 'llm_failed',
      message: error.message,
      details,
      usage: error.usage,
    });
  }
  return failure({
    ctx,
    node,
    code: 'llm_failed',
    message: `llm "${node.id}" failed: ${errorMessage(error)}`,
    details: {
      ...(timeoutMs === undefined ? {} : { timeoutMs }),
    },
  });
}

export async function executeLlmAttempt(
  ctx: AttemptContext,
  deps: LlmHandlerDeps,
): Promise<AttemptOutcome> {
  const node = ctx.node as LlmNode;
  if (typeof ctx.input !== 'string' || ctx.input.trim().length === 0) {
    return failure({
      ctx,
      node,
      code: 'llm_failed',
      message: `llm "${node.id}" is missing rendered prompt`,
    });
  }
  const timeoutMs = effectiveStepTimeoutMs(node);
  const request = buildRequest(ctx, node, ctx.input, timeoutMs);
  try {
    const raw = await deps.port.run(request);
    return { kind: 'ok', ...outputOf(raw) };
  } catch (error) {
    return errorOutcome(ctx, node, error, timeoutMs);
  }
}
