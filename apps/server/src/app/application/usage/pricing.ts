import type { ModelPricingOverride } from '@harnesys/studio-shared';
import type { ManualPrice, UsagePriceSnapshot } from '../../domain/usage/usage-port.ts';
import { isFiniteNumber, type NormalizedUsage } from './usage-normalize.ts';

export type { NormalizedUsage } from './usage-normalize.ts';
export { normalizeUsage } from './usage-normalize.ts';

export type PricingSource = 'provider' | 'manual' | 'catalog' | 'none';

export interface PriceResolution {
  inputPer1M: number | null;
  outputPer1M: number | null;
  cacheReadPer1M: number | null;
  cacheWritePer1M: number | null;
  perImageUsd: number | null;
  perRequestUsd: number | null;
  source: PricingSource;
}

export interface CatalogPricingFields {
  prompt?: string;
  completion?: string;
  input_cache_read?: string;
  input_cache_write?: string;
  image?: string;
  request?: string;
  overrides?: ModelPricingOverride[];
}

export type UsagePricingShape = Pick<
  NormalizedUsage,
  'inputTokens' | 'outputTokens' | 'images' | 'requests'
>;

export interface ResolvePricingInput {
  catalogPricing?: CatalogPricingFields | null;
  override?: ManualPrice | null;
  promptTokens?: number | null;
  usage?: UsagePricingShape;
}

export interface UsageCost {
  costUsd: number;
  pricingSource: PricingSource;
  providerCostUsd: number | null;
  prices: UsagePriceSnapshot | null;
}

const PER_MILLION = 1_000_000;

export function resolvePricing(input: ResolvePricingInput): PriceResolution {
  if (input.override) {
    const overrideInput = input.override.inputPer1M;
    const overrideOutput = input.override.outputPer1M;
    if (isFiniteNumber(overrideInput) && isFiniteNumber(overrideOutput)) {
      return {
        inputPer1M: overrideInput,
        outputPer1M: overrideOutput,
        cacheReadPer1M: null,
        cacheWritePer1M: null,
        perImageUsd: null,
        perRequestUsd: null,
        source: 'manual',
      };
    }
  }
  const catalog = catalogPricesOf(input.catalogPricing, input.promptTokens ?? null);
  if (catalog && catalogAppliesTo(catalog, input.usage)) {
    return { ...catalog, source: 'catalog' };
  }
  return {
    inputPer1M: null,
    outputPer1M: null,
    cacheReadPer1M: null,
    cacheWritePer1M: null,
    perImageUsd: null,
    perRequestUsd: null,
    source: 'none',
  };
}

export function costUsd(
  resolution: PriceResolution,
  usage: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number | null;
    cacheWriteTokens: number | null;
    images?: number | null;
  },
): number {
  const cachedInput = (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0);
  const uncachedInput = Math.max(usage.inputTokens - cachedInput, 0);
  let total = 0;
  total += term(uncachedInput, resolution.inputPer1M);
  total += term(usage.outputTokens, resolution.outputPer1M);
  total += term(usage.cacheReadTokens, resolution.cacheReadPer1M ?? resolution.inputPer1M);
  total += term(usage.cacheWriteTokens, resolution.cacheWritePer1M ?? resolution.inputPer1M);
  total += imageTerm(usage.images ?? null, resolution.perImageUsd);
  total += resolution.perRequestUsd ?? 0;
  return total;
}

export function priceUsage(input: {
  usage: NormalizedUsage;
  catalogPricing?: CatalogPricingFields | null;
  override?: ManualPrice | null;
}): UsageCost {
  const providerCost = input.usage.providerReportedCostUsd;
  if (isFiniteNumber(providerCost)) {
    return {
      costUsd: providerCost,
      pricingSource: 'provider',
      providerCostUsd: providerCost,
      prices: null,
    };
  }
  if (!input.usage.recognized) {
    return { costUsd: 0, pricingSource: 'none', providerCostUsd: null, prices: null };
  }
  const resolution = resolvePricing({
    catalogPricing: input.catalogPricing,
    override: input.override,
    promptTokens: input.usage.inputTokens,
    usage: input.usage,
  });
  return {
    costUsd: costUsd(resolution, input.usage),
    pricingSource: resolution.source,
    providerCostUsd: null,
    prices: priceSnapshotOf(resolution),
  };
}

function priceSnapshotOf(resolution: PriceResolution): UsagePriceSnapshot {
  return {
    inputPer1M: resolution.inputPer1M,
    outputPer1M: resolution.outputPer1M,
    cacheReadPer1M: resolution.cacheReadPer1M ?? resolution.inputPer1M,
    cacheWritePer1M: resolution.cacheWritePer1M ?? resolution.inputPer1M,
    perImageUsd: resolution.perImageUsd,
    perRequestUsd: resolution.perRequestUsd,
  };
}

function catalogPricesOf(
  pricing: CatalogPricingFields | null | undefined,
  promptTokens: number | null,
): Omit<PriceResolution, 'source'> | null {
  if (!pricing || typeof pricing !== 'object') {
    return null;
  }
  const effective = effectivePrices(pricing, promptTokens);
  const inputPer1M = per1M(effective.prompt);
  const outputPer1M = per1M(effective.completion);
  const perImageUsd = parsePrice(effective.image);
  const perRequestUsd = parsePrice(effective.request);
  if (
    inputPer1M === null &&
    outputPer1M === null &&
    perImageUsd === null &&
    perRequestUsd === null
  ) {
    return null;
  }
  return {
    inputPer1M,
    outputPer1M,
    cacheReadPer1M: per1M(effective.input_cache_read),
    cacheWritePer1M: per1M(effective.input_cache_write),
    perImageUsd,
    perRequestUsd,
  };
}

function catalogAppliesTo(
  resolution: Omit<PriceResolution, 'source'>,
  usage: UsagePricingShape | undefined,
): boolean {
  const hasTokenRates = resolution.inputPer1M !== null && resolution.outputPer1M !== null;
  if (usage === undefined) {
    return hasTokenRates;
  }
  const tokenUsage = usage.inputTokens > 0 || usage.outputTokens > 0;
  if (tokenUsage && hasTokenRates) {
    return true;
  }
  if ((usage.images ?? 0) > 0 && resolution.perImageUsd !== null) {
    return true;
  }
  if (((usage.images ?? 0) > 0 || (usage.requests ?? 0) > 0) && resolution.perRequestUsd !== null) {
    return true;
  }
  return false;
}

interface EffectivePrices {
  prompt: string | undefined;
  completion: string | undefined;
  input_cache_read: string | undefined;
  input_cache_write: string | undefined;
  image: string | undefined;
  request: string | undefined;
}

function effectivePrices(
  pricing: CatalogPricingFields,
  promptTokens: number | null,
): EffectivePrices {
  const applicable = applicableOverrides(pricing.overrides, promptTokens);
  return {
    prompt: overriddenPrice(applicable, 'prompt') ?? pricing.prompt,
    completion: overriddenPrice(applicable, 'completion') ?? pricing.completion,
    input_cache_read: overriddenPrice(applicable, 'input_cache_read') ?? pricing.input_cache_read,
    input_cache_write:
      overriddenPrice(applicable, 'input_cache_write') ?? pricing.input_cache_write,
    image: overriddenPrice(applicable, 'image') ?? pricing.image,
    request: overriddenPrice(applicable, 'request') ?? pricing.request,
  };
}

function applicableOverrides(
  overrides: ModelPricingOverride[] | undefined,
  promptTokens: number | null,
): ModelPricingOverride[] {
  if (!overrides || overrides.length === 0 || promptTokens === null) {
    return [];
  }
  return overrides
    .filter((override) => {
      const threshold = override.minPromptTokens;
      return isFiniteNumber(threshold) && threshold > 0 && threshold <= promptTokens;
    })
    .sort((left, right) => left.minPromptTokens - right.minPromptTokens);
}

function overriddenPrice(
  overrides: ModelPricingOverride[],
  key: 'prompt' | 'completion' | 'input_cache_read' | 'input_cache_write' | 'image' | 'request',
): string | undefined {
  let price: string | undefined;
  for (const override of overrides) {
    const value = override[key];
    if (value !== undefined) {
      price = value;
    }
  }
  return price;
}

function per1M(value: string | undefined): number | null {
  const perToken = parsePrice(value);
  return perToken === null ? null : perToken * PER_MILLION;
}

function parsePrice(value: string | undefined): number | null {
  if (typeof value !== 'string' || value.trim() === '') {
    return null;
  }
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function term(tokens: number | null, pricePer1M: number | null): number {
  if (tokens === null || pricePer1M === null) {
    return 0;
  }
  return (tokens / PER_MILLION) * pricePer1M;
}

function imageTerm(images: number | null, perImageUsd: number | null): number {
  if (images === null || perImageUsd === null) {
    return 0;
  }
  return images * perImageUsd;
}
