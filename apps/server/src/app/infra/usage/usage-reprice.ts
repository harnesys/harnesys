import { sql } from 'kysely';
import { normalizeUsage, priceUsage } from '../../application/usage/pricing.ts';
import type {
  UsagePriceSnapshot,
  UsagePricingSource,
  UsageRepriceRequest,
  UsageRepriceResult,
} from '../../domain/usage/usage-port.ts';
import type { OrgExecutor } from '../org-sqlite/org-executor.ts';
import { usagePriceSources } from '../runtime/usage-price-source.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

interface RepriceRow {
  id: string;
  model: string;
  model_id: string;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number | null;
  cache_write_tokens: number | null;
  reasoning_tokens: number | null;
  images: number | null;
  kind: string;
  cost_usd: number;
}

interface ModelPlan {
  modelId: string;
  model: string;
  calls: number;
  costUsd: number;
  pricingSource: UsagePricingSource;
  rows: { id: string; costUsd: number; prices: UsagePriceSnapshot | null }[];
}

interface RepriceCounts {
  calls: number;
  keptCostUsd: number;
  skipped: number;
}

interface RepriceScope {
  orgId: string;
  from: string;
  to: string;
  modelId?: string;
}

interface PlanResult {
  plans: Map<string, ModelPlan>;
  skipped: number;
}

export async function repriceUsage(input: {
  orgId: string;
  executor: OrgExecutor;
  request: UsageRepriceRequest;
}): Promise<UsageRepriceResult> {
  const dryRun = input.request.dryRun ?? true;
  const scope: RepriceScope = {
    orgId: input.orgId,
    from: input.request.from ?? new Date(Date.now() - 30 * DAY_MS).toISOString(),
    to: input.request.to ?? new Date().toISOString(),
    ...(input.request.modelId === undefined ? {} : { modelId: input.request.modelId }),
  };
  const counts = await repriceCounts(input.executor, scope);
  const planned = await planReprice(input.executor, scope, counts.skipped);
  const candidates = [...planned.plans.values()].reduce(
    (total, plan) => total + plan.rows.length,
    0,
  );
  const updated = dryRun
    ? candidates
    : await applyPlans(input.executor, scope.orgId, planned.plans);
  const projected = [...planned.plans.values()].reduce((sum, plan) => sum + plan.costUsd, 0);
  return {
    dryRun,
    scanned: counts.calls,
    updated,
    skipped: planned.skipped,
    totalCostUsd: counts.keptCostUsd + projected,
    byModel: [...planned.plans.values()].map((plan) => ({
      modelId: plan.modelId,
      calls: plan.calls,
      costUsd: plan.costUsd,
      pricingSource: plan.pricingSource,
    })),
  };
}

async function repriceCounts(executor: OrgExecutor, scope: RepriceScope): Promise<RepriceCounts> {
  const row = await scopeQuery(executor, scope)
    .select([
      sql<number | string | null>`count(*)`.as('calls'),
      sql<number | string | null>`sum(case when model_id is null then 1 else 0 end)`.as(
        'null_model_calls',
      ),
      sql<number | string | null>`sum(case when pricing_source = 'provider' then 1 else 0 end)`.as(
        'provider_calls',
      ),
      sql<
        number | string | null
      >`sum(case when pricing_source = 'provider' or model_id is null then cost_usd else 0 end)`.as(
        'kept_cost_usd',
      ),
    ])
    .executeTakeFirstOrThrow();
  return {
    calls: Number(row.calls ?? 0),
    keptCostUsd: Number(row.kept_cost_usd ?? 0),
    skipped: Number(row.null_model_calls ?? 0) + Number(row.provider_calls ?? 0),
  };
}

async function planReprice(
  executor: OrgExecutor,
  scope: RepriceScope,
  initialSkipped: number,
): Promise<PlanResult> {
  const rows = await scopeQuery(executor, scope)
    .select([
      'id',
      'model',
      'model_id',
      'input_tokens',
      'output_tokens',
      'cache_read_tokens',
      'cache_write_tokens',
      'reasoning_tokens',
      'images',
      'kind',
      'cost_usd',
    ])
    .where('pricing_source', '!=', 'provider')
    .where('model_id', 'is not', null)
    .execute();
  const plans = new Map<string, ModelPlan>();
  let skipped = initialSkipped;
  for (const row of rows as RepriceRow[]) {
    const plan = planOf(plans, row);
    const cost = await costOfRow(executor, scope.orgId, row);
    if (cost === null) {
      skipped += 1;
      plan.costUsd += row.cost_usd;
      continue;
    }
    plan.calls += 1;
    plan.costUsd += cost.costUsd;
    plan.pricingSource = cost.pricingSource;
    plan.rows.push({ id: row.id, costUsd: cost.costUsd, prices: cost.prices });
  }
  return { plans, skipped };
}

function planOf(plans: Map<string, ModelPlan>, row: RepriceRow): ModelPlan {
  const known = plans.get(row.model_id);
  if (known !== undefined) {
    return known;
  }
  const created: ModelPlan = {
    modelId: row.model_id,
    model: row.model,
    calls: 0,
    costUsd: 0,
    pricingSource: 'none',
    rows: [],
  };
  plans.set(row.model_id, created);
  return created;
}

async function costOfRow(
  executor: OrgExecutor,
  orgId: string,
  row: RepriceRow,
): Promise<{
  costUsd: number;
  pricingSource: UsagePricingSource;
  prices: UsagePriceSnapshot | null;
} | null> {
  try {
    const sources = await usagePriceSources(executor, orgId, {
      model: row.model,
      modelId: row.model_id,
    });
    const cost = priceUsage({
      usage: normalizeUsage({
        promptTokens: row.input_tokens,
        generatedTokens: row.output_tokens,
        cacheReadTokens: row.cache_read_tokens ?? undefined,
        cacheWriteTokens: row.cache_write_tokens ?? undefined,
        reasoningTokens: row.reasoning_tokens ?? undefined,
        images: row.images ?? undefined,
        ...(row.kind === 'speech' || row.kind === 'transcription' ? { requests: 1 } : {}),
      }),
      catalogPricing: sources.catalogPricing,
      override: sources.override,
    });
    return {
      costUsd: cost.costUsd,
      pricingSource: cost.pricingSource,
      prices: cost.prices,
    };
  } catch {
    return null;
  }
}

async function applyPlans(
  executor: OrgExecutor,
  orgId: string,
  plans: Map<string, ModelPlan>,
): Promise<number> {
  let updated = 0;
  for (const plan of plans.values()) {
    for (const row of plan.rows) {
      await executor
        .updateTable('usage')
        .set({
          cost_usd: row.costUsd,
          pricing_source: plan.pricingSource,
          provider_cost_usd: null,
          input_price_per_1m: row.prices?.inputPer1M ?? null,
          output_price_per_1m: row.prices?.outputPer1M ?? null,
          cache_read_price_per_1m: row.prices?.cacheReadPer1M ?? null,
          cache_write_price_per_1m: row.prices?.cacheWritePer1M ?? null,
          image_price_usd: row.prices?.perImageUsd ?? null,
          request_price_usd: row.prices?.perRequestUsd ?? null,
        })
        .where('org_id', '=', orgId)
        .where('id', '=', row.id)
        .execute();
      updated += 1;
    }
  }
  return updated;
}

function scopeQuery(executor: OrgExecutor, scope: RepriceScope) {
  let query = executor
    .selectFrom('usage')
    .where('org_id', '=', scope.orgId)
    .where('ts', '>=', scope.from)
    .where('ts', '<=', scope.to);
  if (scope.modelId !== undefined) {
    query = query.where('model_id', '=', scope.modelId);
  }
  return query;
}
