import type { ModelPricingOverride } from '@harnesys/studio-shared';
import { resolveModel } from 'harnesys';
import { type Kysely, type Transaction } from 'kysely';
import type { CatalogPricingFields } from '../../application/usage/pricing.ts';
import type { ManualPrice } from '../../domain/usage/usage-port.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export interface UsagePriceSources {
  catalogPricing: CatalogPricingFields | null;
  override: ManualPrice | null;
}

export async function usagePriceSources(
  executor: OrgExecutor,
  orgId: string,
  input: { model: string; modelId: string | null },
): Promise<UsagePriceSources> {
  return {
    catalogPricing: await catalogPricingOf(executor, orgId, input.modelId),
    override: await overrideOf(executor, orgId, input.modelId),
  };
}

async function catalogPricingOf(
  executor: OrgExecutor,
  orgId: string,
  modelId: string | null,
): Promise<CatalogPricingFields | null> {
  if (!modelId) {
    return null;
  }
  const row = await executor
    .selectFrom('llm_models')
    .select(['name', 'metadata'])
    .where('org_id', '=', orgId)
    .where('id', '=', modelId)
    .executeTakeFirst();
  if (!row) {
    return null;
  }
  const metadata = parseMetadata(row.metadata);
  const record = { ...metadata, name: row.name };
  const pricing: unknown = resolveModel(record).pricing;
  return pricingOf(pricing);
}

async function overrideOf(
  executor: OrgExecutor,
  orgId: string,
  modelId: string | null,
): Promise<ManualPrice | null> {
  if (!modelId) {
    return null;
  }
  const row = await executor
    .selectFrom('price_overrides')
    .select(['input_per_1m', 'output_per_1m'])
    .where('org_id', '=', orgId)
    .where('model_id', '=', modelId)
    .limit(1)
    .executeTakeFirst();
  if (!row) {
    return null;
  }
  return { inputPer1M: row.input_per_1m, outputPer1M: row.output_per_1m };
}

function pricingOf(raw: unknown): CatalogPricingFields | null {
  const record = asRecord(raw);
  if (!record) {
    return null;
  }
  const prompt = priceString(record.prompt);
  const completion = priceString(record.completion);
  const inputCacheRead = priceString(record.input_cache_read);
  const inputCacheWrite = priceString(record.input_cache_write);
  const image = priceString(record.image);
  const request = priceString(record.request);
  if (
    prompt === undefined &&
    completion === undefined &&
    inputCacheRead === undefined &&
    inputCacheWrite === undefined &&
    image === undefined &&
    request === undefined
  ) {
    return null;
  }
  const overrides = pricingOverridesOf(record.overrides);
  return {
    prompt,
    completion,
    input_cache_read: inputCacheRead,
    input_cache_write: inputCacheWrite,
    image,
    request,
    ...(overrides ? { overrides } : {}),
  };
}

function pricingOverridesOf(raw: unknown): ModelPricingOverride[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined;
  }
  const overrides: ModelPricingOverride[] = [];
  for (const entry of raw) {
    const record = asRecord(entry);
    if (!record) {
      continue;
    }
    const minPromptTokens = numberOf(record.minPromptTokens);
    if (minPromptTokens === undefined || minPromptTokens <= 0) {
      continue;
    }
    overrides.push({
      minPromptTokens,
      prompt: priceString(record.prompt),
      completion: priceString(record.completion),
      input_cache_read: priceString(record.input_cache_read),
      input_cache_write: priceString(record.input_cache_write),
      image: priceString(record.image),
      request: priceString(record.request),
    });
  }
  return overrides.length > 0 ? overrides : undefined;
}

function parseMetadata(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return asRecord(parsed) ?? {};
  } catch {
    return {};
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function priceString(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  if (typeof value !== 'string' || value.trim() === '') {
    return undefined;
  }
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? value.trim() : undefined;
}

function numberOf(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value !== 'string' || value.trim() === '') {
    return undefined;
  }
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}
