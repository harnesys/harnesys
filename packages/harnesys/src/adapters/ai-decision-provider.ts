import type {
  Experimental_DecisionModelV4,
  Experimental_DecisionModelV4CallOptions,
  Experimental_DecisionModelV4Result,
} from '@ai-sdk/provider';
import { createTypeSafeAi } from '@ai-sdk/typesafe-ai';
import { createOpenRouter, type OpenRouterProvider } from '@openrouter/ai-sdk-provider';
import type { Experimental_DecisionStatePart } from 'ai';
import { experimental_decide as decide } from 'ai';
import { CHARS_PER_TOKEN_ESTIMATE } from '../constants.ts';
import {
  type DecisionAnswer,
  DecisionEndpointError,
  type DecisionRequest,
  type DecisionResult,
  type DecisionState,
  DecisionStateUnsupportedError,
  DecisionUnsupportedError,
  type DecisionUsage,
} from '../domain/decision.ts';
import { driverMechanism } from '../domain/driver-capabilities.ts';
import type { ModelQuotaPort } from '../ports/model-quota.ts';
import type { ModelBinding } from '../ports/models.ts';
import { type AnswerMetadata, answerOf, metadataOf, warningsOf } from './ai-decision-result.ts';
import { modelQuotaKey } from './ai-llm-quota.ts';
import { abortableSleep } from './ai-llm-retry.ts';

const OPENROUTER_DECISIONS_SEGMENT = 'alpha';

export interface EvaluateDecisionOptions {
  signal?: AbortSignal;
  quota?: ModelQuotaPort;
  maxRetries?: number;
}

function decisionsBaseUrlOf(apiUrl: string | undefined): string | undefined {
  if (apiUrl === undefined || apiUrl === '') {
    return undefined;
  }
  const trimmed = apiUrl.replace(/\/+$/, '');
  if (trimmed.endsWith('/v1')) {
    return `${trimmed.slice(0, -'/v1'.length)}/${OPENROUTER_DECISIONS_SEGMENT}`;
  }
  return `${trimmed}/${OPENROUTER_DECISIONS_SEGMENT}`;
}

function estimateStateChars(request: DecisionRequest): number {
  const stateChars =
    typeof request.state === 'string' ? request.state.length : JSON.stringify(request.state).length;
  return stateChars + JSON.stringify(request.questions).length;
}

function fileDataUrl(part: { data: unknown; mediaType: string }, driver: string): string {
  const data = part.data as Record<string, unknown> | undefined;
  if (data !== null && typeof data === 'object' && data.type === 'data') {
    const raw = data.data;
    if (typeof raw === 'string') {
      return `data:${part.mediaType};base64,${raw}`;
    }
    if (raw instanceof Uint8Array) {
      return `data:${part.mediaType};base64,${Buffer.from(raw).toString('base64')}`;
    }
  }
  throw new DecisionStateUnsupportedError(driver, part.mediaType);
}

function openRouterPartOf(part: Experimental_DecisionStatePart, driver: string): unknown {
  if (part.type === 'text') {
    return { type: 'text', text: part.text };
  }
  if (part.type === 'json') {
    return { type: 'json', value: part.value };
  }
  if (!part.mediaType.startsWith('image/')) {
    throw new DecisionStateUnsupportedError(driver, part.mediaType);
  }
  return { type: 'image_url', image_url: { url: fileDataUrl(part, driver) } };
}

function openRouterStateOf(state: DecisionState, driver: string): unknown {
  if (typeof state === 'string' || !Array.isArray(state)) {
    return state;
  }
  return state.map((part) => openRouterPartOf(part, driver));
}

function openRouterDecisionModel(
  provider: OpenRouterProvider,
  modelId: string,
  driver: string,
): Experimental_DecisionModelV4 {
  const model = provider.evaluationModel(modelId);
  return {
    specificationVersion: 'v4',
    provider: model.provider,
    modelId: model.modelId,
    supportedQuestionTypes: model.supportedQuestionTypes,
    doDecide: (options: Experimental_DecisionModelV4CallOptions) =>
      model.doEvaluate({
        ...options,
        state: openRouterStateOf(options.state, driver),
      } as never) as Promise<Experimental_DecisionModelV4Result>,
  };
}

function openRouterDecisionModelFor(binding: ModelBinding): Experimental_DecisionModelV4 {
  const decisionsBaseURL = decisionsBaseUrlOf(binding.apiUrl);
  const provider = createOpenRouter({
    ...(binding.apiKey === undefined ? {} : { apiKey: binding.apiKey }),
    ...(binding.apiUrl === undefined ? {} : { baseURL: binding.apiUrl }),
    ...(decisionsBaseURL === undefined ? {} : { decisionsBaseURL }),
    ...(binding.headers === undefined ? {} : { headers: binding.headers }),
  });
  return openRouterDecisionModel(provider, binding.model.name, binding.driver);
}

function typeSafeDecisionModelFor(binding: ModelBinding): Experimental_DecisionModelV4 {
  if (binding.apiUrl === undefined) {
    throw new DecisionEndpointError(binding.driver);
  }
  const provider = createTypeSafeAi({
    ...(binding.apiKey === undefined ? {} : { apiKey: binding.apiKey }),
    baseURL: binding.apiUrl,
    ...(binding.headers === undefined ? {} : { headers: binding.headers }),
  });
  return provider.decisionModel(binding.model.name);
}

export function decisionModelFor(binding: ModelBinding): Experimental_DecisionModelV4 {
  const mechanism = driverMechanism(binding.driver, 'decision');
  if (mechanism === 'openrouter') {
    return openRouterDecisionModelFor(binding);
  }
  if (mechanism === 'typesafe') {
    return typeSafeDecisionModelFor(binding);
  }
  throw new DecisionUnsupportedError(binding.driver);
}

interface Reservation {
  key: string;
  reservation: string;
}

async function admitBudget(
  binding: ModelBinding,
  estTokens: number,
  quota: ModelQuotaPort | undefined,
  signal: AbortSignal | undefined,
): Promise<Reservation | undefined> {
  const limits = binding.model.rateLimits;
  if (quota === undefined || limits === undefined) {
    return undefined;
  }
  const key = modelQuotaKey(binding);
  for (;;) {
    signal?.throwIfAborted();
    const admission = await quota.admit(key, limits, estTokens);
    if (admission.granted) {
      return admission.reservation === undefined
        ? undefined
        : { key, reservation: admission.reservation };
    }
    await abortableSleep(admission.waitMs ?? 0, signal);
  }
}

interface Attempt {
  answers: Record<string, DecisionAnswer>;
  metadata: AnswerMetadata;
  usage: DecisionUsage;
  modelId?: string;
  warnings: string[];
}

async function runAttempt(
  model: Experimental_DecisionModelV4,
  request: DecisionRequest,
  options: EvaluateDecisionOptions,
): Promise<Attempt> {
  const result = await decide({
    model,
    state: request.state,
    questions: request.questions,
    ...(options.signal === undefined ? {} : { abortSignal: options.signal }),
    ...(options.maxRetries === undefined ? {} : { maxRetries: options.maxRetries }),
  });
  const answers: Record<string, DecisionAnswer> = {};
  for (const id of Object.keys(request.questions)) {
    const answer = answerOf((result.answers as Record<string, unknown>)[id]);
    if (answer !== undefined) {
      answers[id] = answer;
    }
  }
  const usage: DecisionUsage = {
    ...(result.usage.inputTokens === undefined ? {} : { inputTokens: result.usage.inputTokens }),
    ...(result.usage.outputTokens === undefined ? {} : { outputTokens: result.usage.outputTokens }),
    ...(result.usage.totalTokens === undefined ? {} : { totalTokens: result.usage.totalTokens }),
  };
  const metadata = metadataOf(result.providerMetadata);
  if (metadata.cost !== undefined) {
    usage.cost = metadata.cost;
  }
  return {
    answers,
    metadata,
    usage,
    ...(result.response.modelId === undefined ? {} : { modelId: result.response.modelId }),
    warnings: warningsOf(result.warnings),
  };
}

export async function evaluateDecision(
  binding: ModelBinding,
  request: DecisionRequest,
  options: EvaluateDecisionOptions = {},
): Promise<DecisionResult> {
  const model = decisionModelFor(binding);
  const reservation = await admitBudget(
    binding,
    Math.ceil(estimateStateChars(request) / CHARS_PER_TOKEN_ESTIMATE),
    options.quota,
    options.signal,
  );
  const usage: DecisionUsage = {};
  try {
    const attempt = await runAttempt(model, request, options);
    Object.assign(usage, attempt.usage);
    return {
      answers: attempt.answers,
      confidence: attempt.metadata.confidence,
      legend: attempt.metadata.legend,
      usage,
      ...(attempt.modelId === undefined ? {} : { modelId: attempt.modelId }),
      warnings: attempt.warnings,
    };
  } finally {
    if (reservation !== undefined && options.quota !== undefined) {
      await options.quota.settle(
        reservation.key,
        reservation.reservation,
        usage.totalTokens ?? (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0),
      );
    }
  }
}
