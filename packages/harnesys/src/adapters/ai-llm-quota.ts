import { CHARS_PER_TOKEN_ESTIMATE } from '../constants.ts';
import type { AgentGenerationSettings } from '../domain/agent-definition.ts';
import { MODEL_CONCURRENCY_RETRY_MS } from '../domain/model-concurrency.ts';
import type {
  ModelConcurrencyAdmission,
  ModelConcurrencyCounters,
  ModelGatePorts,
} from '../ports/model-concurrency.ts';
import type { QuotaBucket } from '../ports/model-quota.ts';
import type { ModelBinding, ModelRateLimits, ResolvedModel } from '../ports/models.ts';
import type { StreamChunk } from './ai-llm-chunks.ts';
import { abortableSleep } from './ai-llm-retry.ts';

export function usageTokensOf(usage: unknown): number {
  if (!usage || typeof usage !== 'object') {
    return 0;
  }
  const u = usage as Record<string, unknown>;
  if (typeof u.totalTokens === 'number' && Number.isFinite(u.totalTokens)) {
    return u.totalTokens;
  }
  const input = typeof u.inputTokens === 'number' ? u.inputTokens : 0;
  const output = typeof u.outputTokens === 'number' ? u.outputTokens : 0;
  return input + output;
}
export function estimateRequestTokens(prompt: string, messages: unknown[]): number {
  const chars = prompt.length + JSON.stringify(messages ?? []).length;
  return Math.ceil(chars / CHARS_PER_TOKEN_ESTIMATE);
}
export function modelQuotaKey(binding: ModelBinding): string {
  return `${binding.name}:${binding.model.name}`;
}
export function effectiveRateLimits(
  generation: AgentGenerationSettings | undefined,
  providerLimits: ModelRateLimits | undefined,
  model: ResolvedModel,
): ModelRateLimits | undefined {
  if (generation?.modelLimits !== undefined) {
    return generation.modelLimits;
  }
  const merged = { ...providerLimits, ...model.rateLimits };
  return Object.keys(merged).length > 0 ? merged : undefined;
}
function positiveLimit(value: number | undefined): number | null {
  return typeof value === 'number' && value > 0 ? value : null;
}
export function modelConcurrencyCounters(
  binding: ModelBinding,
): ModelConcurrencyCounters | undefined {
  const providerLimit = positiveLimit(binding.maxConcurrent);
  const modelLimit = positiveLimit(binding.model.maxConcurrent);
  if (providerLimit === null && modelLimit === null) {
    return undefined;
  }
  return {
    providerKey: binding.name,
    providerLimit,
    modelKey: modelQuotaKey(binding),
    modelLimit,
  };
}
const MS_PER_SECOND = 1_000;
function throttleChunk(reason: QuotaBucket, waitMs: number): StreamChunk {
  const secs = Math.max(1, Math.round(waitMs / MS_PER_SECOND));
  return {
    type: 'throttle',
    reason,
    delayMs: waitMs,
    message: `Model quota reached (${reason}): waiting ${secs}s until the window resets.`,
  };
}
export interface QuotaLease {
  aborted: boolean;
  settle(actualTokens: number | undefined): Promise<void>;
}
const idleLease: QuotaLease = { aborted: false, settle: async () => {} };
const abortedLease: QuotaLease = { aborted: true, settle: async () => {} };
interface QuotaReservation {
  aborted: boolean;
  reservation?: string;
}
async function* reserveQuota(input: {
  gate: ModelGatePorts;
  binding: ModelBinding;
  limits: ModelRateLimits | undefined;
  prompt: string;
  messages: unknown[];
  signal?: AbortSignal;
}): AsyncGenerator<StreamChunk, QuotaReservation, unknown> {
  if (input.limits === undefined) {
    return { aborted: false };
  }
  const key = modelQuotaKey(input.binding);
  const estTokens = estimateRequestTokens(input.prompt, input.messages);
  for (;;) {
    if (input.signal?.aborted) {
      return { aborted: true };
    }
    const admission = await input.gate.quota.admit(key, input.limits, estTokens);
    if (admission.granted && admission.reservation !== undefined) {
      return { aborted: false, reservation: admission.reservation };
    }
    yield throttleChunk(admission.reason ?? 'rpm', admission.waitMs ?? 0);
    await abortableSleep(admission.waitMs ?? 0, input.signal);
  }
}
type AdmissionPass =
  | { kind: 'aborted' }
  | { kind: 'blocked' }
  | { kind: 'granted'; reservation?: string; concurrencyLeaseId?: string };

type GrantedPass = Extract<AdmissionPass, { kind: 'granted' }>;

interface AdmissionInput {
  gate: ModelGatePorts;
  binding: ModelBinding;
  counters: ModelConcurrencyCounters | undefined;
  limits: ModelRateLimits | undefined;
  prompt: string;
  messages: unknown[];
  signal?: AbortSignal;
}

async function releasePartialAdmission(
  gate: ModelGatePorts,
  quotaKey: string,
  reservation: string | undefined,
  concurrencyLeaseId: string | undefined,
): Promise<void> {
  if (reservation !== undefined) {
    await gate.quota.settle(quotaKey, reservation, undefined);
  }
  if (concurrencyLeaseId !== undefined) {
    await gate.concurrency.release(concurrencyLeaseId);
  }
}

async function* admissionPass(input: AdmissionInput): AsyncGenerator<StreamChunk, AdmissionPass> {
  const admitted = yield* reserveQuota(input);
  if (admitted.aborted) {
    return { kind: 'aborted' };
  }
  const quotaKey = modelQuotaKey(input.binding);
  const reservation = admitted.reservation;
  if (input.counters === undefined) {
    return { kind: 'granted', ...(reservation === undefined ? {} : { reservation }) };
  }
  let admission: ModelConcurrencyAdmission;
  try {
    admission = await input.gate.concurrency.acquire(input.counters);
  } catch (error) {
    await releasePartialAdmission(input.gate, quotaKey, reservation, undefined);
    throw error;
  }
  if (admission.kind !== 'granted') {
    await releasePartialAdmission(input.gate, quotaKey, reservation, undefined);
    return { kind: 'blocked' };
  }
  return {
    kind: 'granted',
    ...(reservation === undefined ? {} : { reservation }),
    concurrencyLeaseId: admission.leaseId,
  };
}

function leaseOf(gate: ModelGatePorts, quotaKey: string, pass: GrantedPass): QuotaLease {
  const { reservation, concurrencyLeaseId } = pass;
  return {
    aborted: false,
    settle: async (actualTokens) => {
      try {
        if (reservation !== undefined) {
          await gate.quota.settle(quotaKey, reservation, actualTokens);
        }
      } finally {
        if (concurrencyLeaseId !== undefined) {
          await gate.concurrency.release(concurrencyLeaseId);
        }
      }
    },
  };
}
export async function* acquireLease(input: {
  gate?: ModelGatePorts;
  binding: ModelBinding;
  generation?: AgentGenerationSettings;
  prompt: string;
  messages: unknown[];
  signal?: AbortSignal;
}): AsyncGenerator<StreamChunk, QuotaLease, unknown> {
  const { gate, binding, generation, prompt, messages, signal } = input;
  if (gate === undefined) {
    return idleLease;
  }
  const counters = modelConcurrencyCounters(binding);
  const limits = effectiveRateLimits(generation, binding.rateLimits, binding.model);
  if (counters === undefined && limits === undefined) {
    return idleLease;
  }
  const quotaKey = modelQuotaKey(binding);
  for (;;) {
    if (signal?.aborted) {
      return abortedLease;
    }
    const pass = yield* admissionPass({
      gate,
      binding,
      counters,
      limits,
      prompt,
      messages,
      signal,
    });
    if (pass.kind === 'aborted') {
      return abortedLease;
    }
    if (pass.kind === 'blocked') {
      await abortableSleep(MODEL_CONCURRENCY_RETRY_MS, signal);
      continue;
    }
    if (signal?.aborted) {
      await releasePartialAdmission(gate, quotaKey, pass.reservation, pass.concurrencyLeaseId);
      return abortedLease;
    }
    return leaseOf(gate, quotaKey, pass);
  }
}
