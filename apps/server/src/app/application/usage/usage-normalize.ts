export interface NormalizedUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number | null;
  cacheWriteTokens: number | null;
  reasoningTokens: number | null;
  images: number | null;
  requests: number | null;
  providerReportedCostUsd: number | null;
  recognized: boolean;
}

const TOKEN_INPUT_KEYS = [
  'inputTokens',
  'promptTokens',
  'input_tokens',
  'prompt_tokens',
  'input',
] as const;
const TOKEN_OUTPUT_KEYS = [
  'outputTokens',
  'generatedTokens',
  'output_tokens',
  'completion_tokens',
  'output',
] as const;
const TOKEN_CACHE_READ_KEYS = [
  'cacheReadTokens',
  'cache_read_tokens',
  'cache_read_input_tokens',
  'cacheRead',
  'cachedInputTokens',
] as const;
const TOKEN_CACHE_WRITE_KEYS = [
  'cacheWriteTokens',
  'cache_write_tokens',
  'cache_creation_input_tokens',
  'cacheWrite',
] as const;
const TOKEN_REASONING_KEYS = ['reasoningTokens', 'reasoning_tokens', 'reasoning'] as const;
const PROVIDER_COST_KEYS = [
  'providerCostUsd',
  'cost_usd',
  'costUSD',
  'total_cost',
  'cost',
] as const;
const IMAGE_COUNT_KEYS = ['images', 'image_count'] as const;
const REQUEST_COUNT_KEYS = ['requests', 'requestCount', 'request_count'] as const;

export function normalizeUsage(raw: unknown): NormalizedUsage {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: null,
      cacheWriteTokens: null,
      reasoningTokens: null,
      images: null,
      requests: null,
      providerReportedCostUsd: null,
      recognized: false,
    };
  }
  const record = raw as Record<string, unknown>;
  const inputDetails = nestedObjectOf(record.inputTokenDetails);
  const outputDetails = nestedObjectOf(record.outputTokenDetails);
  const inputTokens = firstFiniteOf(record, TOKEN_INPUT_KEYS);
  const outputTokens = firstFiniteOf(record, TOKEN_OUTPUT_KEYS);
  const cacheReadTokens =
    firstFiniteOf(record, TOKEN_CACHE_READ_KEYS) ??
    (inputDetails === null ? null : firstFiniteOf(inputDetails, TOKEN_CACHE_READ_KEYS));
  const cacheWriteTokens =
    firstFiniteOf(record, TOKEN_CACHE_WRITE_KEYS) ??
    (inputDetails === null ? null : firstFiniteOf(inputDetails, TOKEN_CACHE_WRITE_KEYS));
  const reasoningTokens =
    firstFiniteOf(record, TOKEN_REASONING_KEYS) ??
    (outputDetails === null ? null : firstFiniteOf(outputDetails, TOKEN_REASONING_KEYS));
  const providerReportedCostUsd = firstFiniteOf(record, PROVIDER_COST_KEYS);
  const images = imageCountOf(record);
  const requests = firstFiniteOf(record, REQUEST_COUNT_KEYS);
  const recognized =
    inputTokens !== null ||
    outputTokens !== null ||
    providerReportedCostUsd !== null ||
    images !== null ||
    requests !== null;
  return {
    inputTokens: inputTokens ?? 0,
    outputTokens: outputTokens ?? 0,
    cacheReadTokens,
    cacheWriteTokens,
    reasoningTokens,
    images,
    requests,
    providerReportedCostUsd,
    recognized,
  };
}

function nestedObjectOf(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function imageCountOf(record: Record<string, unknown>): number | null {
  const direct = firstPositiveOf(record, IMAGE_COUNT_KEYS);
  if (direct !== null) {
    return direct;
  }
  const nested = record.raw;
  if (!nested || typeof nested !== 'object' || Array.isArray(nested)) {
    return null;
  }
  return firstPositiveOf(nested as Record<string, unknown>, IMAGE_COUNT_KEYS);
}

function firstPositiveOf(record: Record<string, unknown>, keys: readonly string[]): number | null {
  for (const key of keys) {
    const value = record[key];
    if (isFiniteNumber(value) && value > 0) {
      return value;
    }
  }
  return null;
}

function firstFiniteOf(record: Record<string, unknown>, keys: readonly string[]): number | null {
  for (const key of keys) {
    const value = record[key];
    if (isFiniteNumber(value)) {
      return value;
    }
  }
  return null;
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}
