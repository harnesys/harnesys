import {
  type DecisionModelRef,
  type DecisionNode,
  type DecisionQuestions,
  type WorkflowDecisionOutput,
  WorkflowDecisionOutputSchema,
} from '@harnesys/contracts';
import { effectiveStepTimeoutMs } from 'harnesys';
import {
  WorkflowDecisionStepError,
  type WorkflowDecisionStepPort,
  type WorkflowDecisionStepRequest,
} from '../../../domain/workflow/run/workflow-decision.port.ts';
import type { AttemptContext, AttemptOutcome } from './workflow-node-context.ts';

export interface DecisionHandlerDeps {
  port: WorkflowDecisionStepPort;
}

interface RenderedDecisionInput {
  state: string | Record<string, unknown>;
  questions: DecisionQuestions;
  images?: string[];
  model?: DecisionModelRef;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function decisionModelOf(value: unknown): DecisionModelRef | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (!isRecord(value) || typeof value.provider !== 'string' || typeof value.model !== 'string') {
    return undefined;
  }
  return { provider: value.provider, model: value.model };
}

function parseRenderedInput(
  value: unknown,
): { ok: true; input: RenderedDecisionInput } | { ok: false; message: string } {
  if (!isRecord(value)) {
    return { ok: false, message: 'decision step input must be an object' };
  }
  const state = value.state;
  if (!(typeof state === 'string' || isRecord(state))) {
    return { ok: false, message: 'decision step input is missing rendered state' };
  }
  const questions = value.questions;
  if (!isRecord(questions) || Object.keys(questions).length === 0) {
    return { ok: false, message: 'decision step input is missing rendered questions' };
  }
  const images = value.images;
  if (
    images !== undefined &&
    (!Array.isArray(images) || !images.every((entry) => typeof entry === 'string'))
  ) {
    return { ok: false, message: 'decision step input images must be an array of strings' };
  }
  const model = decisionModelOf(value.model);
  if (value.model !== undefined && model === undefined) {
    return { ok: false, message: 'decision step input model must be { provider, model }' };
  }
  return {
    ok: true,
    input: {
      state,
      questions: questions as DecisionQuestions,
      ...(images === undefined ? {} : { images }),
      ...(model === undefined ? {} : { model }),
    },
  };
}

function failure(
  ctx: AttemptContext,
  node: DecisionNode,
  code: 'decision_failed' | 'decision_timeout',
  message: string,
  details: Record<string, unknown> = {},
): AttemptOutcome {
  return {
    kind: 'failed',
    error: {
      code,
      message,
      nodeId: node.id,
      pathKey: ctx.pathKey,
      details,
    },
    failureKind: code === 'decision_timeout' ? 'timeout' : 'failed',
  };
}

function usageOf(output: WorkflowDecisionOutput): {
  costUsd: number;
  tokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
} {
  const usage = output.usage;
  const inputTokens = usage.inputTokens ?? 0;
  const outputTokens = usage.outputTokens ?? 0;
  return {
    costUsd: usage.cost ?? 0,
    tokens: usage.totalTokens ?? inputTokens + outputTokens,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  };
}

export async function executeDecisionAttempt(
  ctx: AttemptContext,
  deps: DecisionHandlerDeps,
): Promise<AttemptOutcome> {
  const node = ctx.node as DecisionNode;
  const parsed = parseRenderedInput(ctx.input);
  if (!parsed.ok) {
    return failure(ctx, node, 'decision_failed', `decision "${node.id}" ${parsed.message}`);
  }
  const timeoutMs = effectiveStepTimeoutMs(node);
  const request = buildDecisionRequest(ctx, node, parsed.input, timeoutMs);
  try {
    const rawOutput = await deps.port.evaluate(request);
    return decisionOutput(ctx, node, rawOutput);
  } catch (error) {
    return decisionError(ctx, node, error, timeoutMs);
  }
}

function buildDecisionRequest(
  ctx: AttemptContext,
  node: DecisionNode,
  input: RenderedDecisionInput,
  timeoutMs: number | undefined,
): WorkflowDecisionStepRequest {
  const model = input.model ?? node.model;
  return {
    orgId: ctx.session.run.orgId,
    runId: ctx.session.run.id,
    workflowRunId: ctx.session.run.id,
    nodeId: node.id,
    pathKey: ctx.pathKey,
    attempt: ctx.attempt.attempt,
    state: input.state,
    ...(input.images === undefined ? {} : { images: input.images }),
    questions: input.questions,
    ...(model === undefined ? {} : { model }),
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  };
}

function decisionOutput(
  ctx: AttemptContext,
  node: DecisionNode,
  rawOutput: unknown,
): AttemptOutcome {
  const validated = WorkflowDecisionOutputSchema.safeParse(rawOutput);
  if (!validated.success) {
    return failure(
      ctx,
      node,
      'decision_failed',
      `decision "${node.id}" returned an invalid output: ${validated.error.issues
        .map((issue) => `${issue.path.join('.') || '$'}: ${issue.message}`)
        .join('; ')}`,
      { issues: validated.error.issues },
    );
  }
  return {
    kind: 'ok',
    output: validated.data,
    usage: usageOf(validated.data),
  };
}

function decisionFailureCode(error: unknown): 'decision_failed' | 'decision_timeout' {
  if (error instanceof WorkflowDecisionStepError) {
    return error.code;
  }
  if (isRecord(error) && (error.code === 'decision_timeout' || error.code === 'decision_failed')) {
    return error.code;
  }
  return 'decision_failed';
}

function decisionErrorMessage(error: unknown): string {
  if (error instanceof WorkflowDecisionStepError) {
    return error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  if (isRecord(error) && typeof error.message === 'string') {
    return error.message;
  }
  return errorMessage(error);
}

function decisionFailureMessage(
  rawMessage: string,
  code: 'decision_failed' | 'decision_timeout',
  nodeId: string,
  timeoutMs: number | undefined,
): string {
  if (rawMessage.trim().length > 0 && rawMessage !== '[object Object]') {
    return rawMessage;
  }
  if (code === 'decision_timeout') {
    return `decision "${nodeId}" timed out${timeoutMs === undefined ? '' : ` after ${timeoutMs}ms`}`;
  }
  return `decision "${nodeId}" failed`;
}

function decisionError(
  ctx: AttemptContext,
  node: DecisionNode,
  error: unknown,
  timeoutMs: number | undefined,
): AttemptOutcome {
  const details = error instanceof WorkflowDecisionStepError ? { ...(error.details ?? {}) } : {};
  const code = decisionFailureCode(error);
  const rawMessage = decisionErrorMessage(error);
  const message = decisionFailureMessage(rawMessage, code, node.id, timeoutMs);
  return failure(ctx, node, code, message, {
    ...details,
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  });
}
