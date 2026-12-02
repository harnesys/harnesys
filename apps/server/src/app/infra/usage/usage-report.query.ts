import type { Kysely, RawBuilder, Transaction } from 'kysely';
import { sql } from 'kysely';
import type { UsageGroupRow, UsageMemberAggregateRow } from '../../domain/usage/usage-port.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export interface UsageReportQuery {
  orgId: string;
  executor: OrgExecutor;
  keyExpr: RawBuilder<string | null>;
  from: string;
  to: string;
  agents?: string[];
}

export async function selectUsageReportRows({
  orgId,
  executor,
  keyExpr,
  from,
  to,
  agents,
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
      >`sum(case when usage.pricing_source = 'none' then 1 else 0 end)`.as('unpriced'),
      sql<
        number | string | null
      >`sum(case when usage.cost_usd = 0 and usage.pricing_source != 'none' then 1 else 0 end)`.as(
        'zero_priced',
      ),
      sql<number | string | null>`count(*)`.as('runs'),
    ])
    .where('usage.org_id', '=', orgId)
    .where('usage.ts', '>=', from)
    .where('usage.ts', '<=', to);
  const filtered =
    agents && agents.length > 0 ? query.where('usage.agent_id', 'in', agents) : query;
  const rows = await filtered.groupBy(keyExpr).orderBy(sql`sum(usage.cost_usd) desc`).execute();
  return rows.map((row) => ({
    key: row.key,
    inputTokens: Number(row.input_tokens ?? 0),
    outputTokens: Number(row.output_tokens ?? 0),
    cacheReadTokens: Number(row.cache_read_tokens ?? 0),
    cacheWriteTokens: Number(row.cache_write_tokens ?? 0),
    reasoningTokens: Number(row.reasoning_tokens ?? 0),
    costUsd: Number(row.cost_usd ?? 0),
    unpriced: Number(row.unpriced ?? 0),
    zeroPriced: Number(row.zero_priced ?? 0),
    runs: Number(row.runs ?? 0),
  }));
}

export interface MemberAggregateQuery {
  orgId: string;
  executor: OrgExecutor;
  from: string;
  to: string;
  agents?: string[];
}

export async function selectMemberAggregate({
  orgId,
  executor,
  from,
  to,
  agents,
}: MemberAggregateQuery): Promise<UsageMemberAggregateRow[]> {
  const query = executor
    .selectFrom('usage')
    .leftJoin('runs', (join) =>
      join.onRef('runs.run_id', '=', 'usage.run_id').on('runs.org_id', '=', orgId),
    )
    .select([
      'runs.started_by_user_id',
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
      sql<number | string | null>`count(distinct usage.run_id)`.as('runs'),
    ])
    .where('usage.org_id', '=', orgId)
    .where('usage.ts', '>=', from)
    .where('usage.ts', '<=', to);
  const filtered =
    agents && agents.length > 0 ? query.where('usage.agent_id', 'in', agents) : query;
  const rows = await filtered.groupBy('runs.started_by_user_id').execute();
  return rows.map((row) => ({
    startedByUserId: row.started_by_user_id,
    inputTokens: Number(row.input_tokens ?? 0),
    outputTokens: Number(row.output_tokens ?? 0),
    cacheReadTokens: Number(row.cache_read_tokens ?? 0),
    cacheWriteTokens: Number(row.cache_write_tokens ?? 0),
    reasoningTokens: Number(row.reasoning_tokens ?? 0),
    costUsd: Number(row.cost_usd ?? 0),
    runs: Number(row.runs ?? 0),
  }));
}
