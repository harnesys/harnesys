import type { NewUsageRecord, PriceOverride } from '../../domain/usage/usage-port.ts';

export interface PriceOverrideRow {
  model_id: string;
  input_per_1m: number;
  output_per_1m: number;
}

export function usageValuesOf(orgId: string, record: NewUsageRecord) {
  return {
    ...identityValuesOf(orgId, record),
    ...tokenValuesOf(record),
    ...costValuesOf(record),
  };
}

function identityValuesOf(orgId: string, record: NewUsageRecord) {
  return {
    id: record.id,
    org_id: orgId,
    ts: record.ts,
    thread_id: record.threadId ?? null,
    project_id: record.projectId ?? null,
    user_id: record.userId ?? null,
    agent_id: record.agentId ?? null,
    run_id: record.runId ?? null,
    model: record.model,
    model_id: record.modelId ?? null,
    idempotency_key: record.idempotencyKey ?? null,
  };
}

function tokenValuesOf(record: NewUsageRecord) {
  return {
    input_tokens: record.inputTokens,
    output_tokens: record.outputTokens,
    cache_read_tokens: record.cacheReadTokens ?? null,
    cache_write_tokens: record.cacheWriteTokens ?? null,
    reasoning_tokens: record.reasoningTokens ?? null,
    images: record.images ?? null,
    duration_ms: record.durationMs ?? null,
    kind: record.kind ?? 'chat',
    purpose: record.purpose ?? 'run.chat',
    status: record.status ?? 'ok',
  };
}

function costValuesOf(record: NewUsageRecord) {
  return {
    cost_usd: record.costUsd ?? 0,
    pricing_source: record.pricingSource ?? 'none',
    provider_cost_usd: record.providerCostUsd ?? null,
    input_price_per_1m: record.prices?.inputPer1M ?? null,
    output_price_per_1m: record.prices?.outputPer1M ?? null,
    cache_read_price_per_1m: record.prices?.cacheReadPer1M ?? null,
    cache_write_price_per_1m: record.prices?.cacheWritePer1M ?? null,
    image_price_usd: record.prices?.perImageUsd ?? null,
    request_price_usd: record.prices?.perRequestUsd ?? null,
  };
}

export function toPriceOverride(row: PriceOverrideRow): PriceOverride {
  return {
    modelId: row.model_id,
    inputPer1M: row.input_per_1m,
    outputPer1M: row.output_per_1m,
  };
}
