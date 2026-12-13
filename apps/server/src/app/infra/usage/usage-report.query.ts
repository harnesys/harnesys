import type { Kysely, RawBuilder, Transaction } from 'kysely';
import { sql } from 'kysely';
import type {
  UsageGroupRow,
  UsageMemberAggregateRow,
  UsagePricingCoverage,
  UsageTotals,
} from '../../domain/usage/usage-port.ts';
import { tokenBreakdownOf } from '../../domain/usage/usage-port.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export interface UsageReportQuery {
  orgId: string;
  executor: OrgExecutor;
  keyExpr: RawBuilder<string | null>;
  from: string;
  to: string;
  agents?: string[];
  models?: string[];
}

export async function selectUsageReportRows({
  orgId,
  executor,
  keyExpr,
  from,
  to,
  agents,
  models,
}: UsageReportQuery): Promise<UsageGroupRow[]> {
  const query = executor
    .selectFrom('usage')
    .select([
      keyExpr.as('key'),
      sql<number | string | null>`sum(usage.input_tokens)`.as('input_tokens'),
      sql<number | string | null>`sum(usage.output_tokens)`.as('output_tokens'),
      sql<number | string | null>`sum(coalesce(usage.cache_read_tokens, 0))`.as(
        'cache_read_tokens',
      ),
      sql<number | string | null>`sum(coalesce(usage.cache_write_tokens, 0))`.as(
        'cache_write_tokens',
      ),
      sql<number | string | null>`sum(coalesce(usage.reasoning_tokens, 0))`.as('reasoning_tokens'),
      sql<number | string | null>`sum(usage.cost_usd)`.as('cost_usd'),
      sql<
        number | string | null
      >`sum(case when usage.pricing_source = 'none' and usage.status <> 'error' then 1 else 0 end)`.as(
        'unpriced',
      ),
      sql<
        number | string | null
      >`sum(case when usage.cost_usd = 0 and usage.pricing_source != 'none' then 1 else 0 end)`.as(
        'zero_priced',
      ),
      sql<number | string | null>`count(*)`.as('calls'),
      sql<number | string | null>`count(distinct usage.run_id)`.as('runs'),
    ])
    .where('usage.org_id', '=', orgId)
    .where('usage.ts', '>=', from)
    .where('usage.ts', '<=', to);
  const filtered = (() => {
    let next = query;
    if (agents && agents.length > 0) {
      next = next.where('usage.agent_id', 'in', agents);
    }
    if (models && models.length > 0) {
      next = next.where('usage.model', 'in', models);
    }
    return next;
  })();
  const rows = await filtered.groupBy(keyExpr).orderBy(sql`sum(usage.cost_usd) desc`).execute();
  return rows.map((row) => ({
    key: row.key,
    label: null,
    ...tokenBreakdownOf({
      inputTokens: Number(row.input_tokens ?? 0),
      outputTokens: Number(row.output_tokens ?? 0),
      cacheReadTokens: Number(row.cache_read_tokens ?? 0),
      cacheWriteTokens: Number(row.cache_write_tokens ?? 0),
      reasoningTokens: Number(row.reasoning_tokens ?? 0),
    }),
    costUsd: Number(row.cost_usd ?? 0),
    unpriced: Number(row.unpriced ?? 0),
    zeroPriced: Number(row.zero_priced ?? 0),
    calls: Number(row.calls ?? 0),
    runs: Number(row.runs ?? 0),
  }));
}

export interface UsageTotalsQuery {
  orgId: string;
  executor: OrgExecutor;
  from: string;
  to: string;
  agents?: string[];
  models?: string[];
}

export interface UsageTotalsResult {
  totals: UsageTotals;
  pricing: UsagePricingCoverage;
}

export async function selectUsageTotals({
  orgId,
  executor,
  from,
  to,
  agents,
  models,
}: UsageTotalsQuery): Promise<UsageTotalsResult> {
  const query = executor
    .selectFrom('usage')
    .select([
      sql<number | string | null>`sum(usage.input_tokens)`.as('input_tokens'),
      sql<number | string | null>`sum(usage.output_tokens)`.as('output_tokens'),
      sql<number | string | null>`sum(coalesce(usage.cache_read_tokens, 0))`.as(
        'cache_read_tokens',
      ),
      sql<number | string | null>`sum(coalesce(usage.cache_write_tokens, 0))`.as(
        'cache_write_tokens',
      ),
      sql<number | string | null>`sum(coalesce(usage.reasoning_tokens, 0))`.as('reasoning_tokens'),
      sql<number | string | null>`sum(usage.cost_usd)`.as('cost_usd'),
      sql<number | string | null>`count(*)`.as('calls'),
      sql<number | string | null>`count(distinct usage.run_id)`.as('runs'),
      sql<
        number | string | null
      >`sum(case when usage.pricing_source = 'none' and usage.status <> 'error' then 1 else 0 end)`.as(
        'unpriced_calls',
      ),
      sql<
        number | string | null
      >`sum(case when usage.cost_usd = 0 and usage.pricing_source != 'none' then 1 else 0 end)`.as(
        'zero_priced_calls',
      ),
      sql<
        number | string | null
      >`sum(case when usage.pricing_source = 'provider' then 1 else 0 end)`.as('provider_calls'),
      sql<
        number | string | null
      >`sum(case when usage.pricing_source = 'manual' then 1 else 0 end)`.as('manual_calls'),
      sql<
        number | string | null
      >`sum(case when usage.pricing_source = 'catalog' then 1 else 0 end)`.as('catalog_calls'),
    ])
    .where('usage.org_id', '=', orgId)
    .where('usage.ts', '>=', from)
    .where('usage.ts', '<=', to);
  const filtered = (() => {
    let next = query;
    if (agents && agents.length > 0) {
      next = next.where('usage.agent_id', 'in', agents);
    }
    if (models && models.length > 0) {
      next = next.where('usage.model', 'in', models);
    }
    return next;
  })();
  const row = await filtered.executeTakeFirstOrThrow();
  const breakdown = tokenBreakdownOf({
    inputTokens: Number(row.input_tokens ?? 0),
    outputTokens: Number(row.output_tokens ?? 0),
    cacheReadTokens: Number(row.cache_read_tokens ?? 0),
    cacheWriteTokens: Number(row.cache_write_tokens ?? 0),
    reasoningTokens: Number(row.reasoning_tokens ?? 0),
  });
  return {
    totals: {
      ...breakdown,
      costUsd: Number(row.cost_usd ?? 0),
      calls: Number(row.calls ?? 0),
      runs: Number(row.runs ?? 0),
      unpricedCalls: Number(row.unpriced_calls ?? 0),
      zeroPricedCalls: Number(row.zero_priced_calls ?? 0),
    },
    pricing: {
      providerCalls: Number(row.provider_calls ?? 0),
      manualCalls: Number(row.manual_calls ?? 0),
      catalogCalls: Number(row.catalog_calls ?? 0),
      noneCalls: Number(row.unpriced_calls ?? 0),
    },
  };
}

export interface MemberAggregateQuery {
  orgId: string;
  executor: OrgExecutor;
  from: string;
  to: string;
  agents?: string[];
  models?: string[];
}

export async function selectMemberAggregate({
  orgId,
  executor,
  from,
  to,
  agents,
  models,
}: MemberAggregateQuery): Promise<UsageMemberAggregateRow[]> {
  const query = executor
    .selectFrom('usage')
    .leftJoin('runs', (join) =>
      join.onRef('runs.run_id', '=', 'usage.run_id').on('runs.org_id', '=', orgId),
    )
    .select([
      sql<string | null>`coalesce(usage.user_id, runs.started_by_user_id)`.as('started_by_user_id'),
      sql<number | string | null>`sum(usage.input_tokens)`.as('input_tokens'),
      sql<number | string | null>`sum(usage.output_tokens)`.as('output_tokens'),
      sql<number | string | null>`sum(coalesce(usage.cache_read_tokens, 0))`.as(
        'cache_read_tokens',
      ),
      sql<number | string | null>`sum(coalesce(usage.cache_write_tokens, 0))`.as(
        'cache_write_tokens',
      ),
      sql<number | string | null>`sum(coalesce(usage.reasoning_tokens, 0))`.as('reasoning_tokens'),
      sql<number | string | null>`sum(usage.cost_usd)`.as('cost_usd'),
      sql<number | string | null>`count(*)`.as('calls'),
      sql<number | string | null>`count(distinct usage.run_id)`.as('runs'),
    ])
    .where('usage.org_id', '=', orgId)
    .where('usage.ts', '>=', from)
    .where('usage.ts', '<=', to);
  const filtered = (() => {
    let next = query;
    if (agents && agents.length > 0) {
      next = next.where('usage.agent_id', 'in', agents);
    }
    if (models && models.length > 0) {
      next = next.where('usage.model', 'in', models);
    }
    return next;
  })();
  const rows = await filtered
    .groupBy(sql`coalesce(usage.user_id, runs.started_by_user_id)`)
    .execute();
  return rows.map((row) => ({
    startedByUserId: row.started_by_user_id,
    inputTokens: Number(row.input_tokens ?? 0),
    outputTokens: Number(row.output_tokens ?? 0),
    cacheReadTokens: Number(row.cache_read_tokens ?? 0),
    cacheWriteTokens: Number(row.cache_write_tokens ?? 0),
    reasoningTokens: Number(row.reasoning_tokens ?? 0),
    costUsd: Number(row.cost_usd ?? 0),
    calls: Number(row.calls ?? 0),
    runs: Number(row.runs ?? 0),
  }));
}
