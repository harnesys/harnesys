import type { Kysely, Transaction } from 'kysely';
import { sql } from 'kysely';
import type { UsageRunsReport } from '../../../domain/usage/usage-port.ts';
import type { OrgSession } from '../persistence-provider.ts';
import type { OrgDB } from '../schema/org-db.ts';
import { pricingSourceOf } from './usage-report.helpers.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export interface RunsReportQuery {
  executor: OrgExecutor;
  orgId: string;
  session: OrgSession;
  from: string;
  to: string;
  limit: number;
}

export async function selectRunsReport({
  executor,
  orgId,
  session,
  from,
  to,
  limit,
}: RunsReportQuery): Promise<UsageRunsReport> {
  const agentId =
    session.dialect === 'postgres'
      ? sql<string | null>`min(usage.agent_id)`.as('agent_id')
      : sql<string | null>`usage.agent_id`.as('agent_id');
  const modelId =
    session.dialect === 'postgres'
      ? sql<string | null>`min(usage.model_id)`.as('model_id')
      : sql<string | null>`usage.model_id`.as('model_id');
  const pricingSource =
    session.dialect === 'postgres'
      ? sql<string>`min(usage.pricing_source)`.as('pricing_source')
      : sql<string>`usage.pricing_source`.as('pricing_source');
  const rows = await executor
    .selectFrom('usage')
    .select([
      sql<string>`usage.run_id`.as('run_id'),
      sql<string>`usage.model`.as('model'),
      agentId,
      modelId,
      pricingSource,
      sql<number | string | null>`sum(usage.input_tokens)`.as('input_tokens_total'),
      sql<number | string | null>`sum(usage.output_tokens)`.as('output_tokens_total'),
      sql<number | string | null>`sum(coalesce(usage.cache_read_tokens, 0))`.as(
        'cache_read_tokens_total',
      ),
      sql<number | string | null>`sum(coalesce(usage.cache_write_tokens, 0))`.as(
        'cache_write_tokens_total',
      ),
      sql<number | string | null>`sum(usage.cost_usd)`.as('cost_usd_total'),
      sql<string>`max(usage.ts)`.as('last_ts'),
    ])
    .where('org_id', '=', orgId)
    .where('ts', '>=', from)
    .where('ts', '<=', to)
    .groupBy(['run_id', 'model'])
    .orderBy(sql`sum(usage.cost_usd) desc`)
    .limit(limit)
    .execute();
  const totals = await executor
    .selectFrom('usage')
    .select([
      sql<number | string | null>`sum(usage.input_tokens)`.as('input_tokens_total'),
      sql<number | string | null>`sum(usage.output_tokens)`.as('output_tokens_total'),
      sql<number | string | null>`sum(usage.cost_usd)`.as('cost_usd_total'),
      sql<number | string | null>`count(distinct usage.run_id)`.as('runs_total'),
    ])
    .where('org_id', '=', orgId)
    .where('ts', '>=', from)
    .where('ts', '<=', to)
    .executeTakeFirst();
  return {
    rows: rows.map((row) => ({
      runId: row.run_id,
      agentId: row.agent_id,
      model: row.model,
      modelId: row.model_id,
      inputTokens: Number(row.input_tokens_total ?? 0),
      outputTokens: Number(row.output_tokens_total ?? 0),
      cacheReadTokens: Number(row.cache_read_tokens_total ?? 0),
      cacheWriteTokens: Number(row.cache_write_tokens_total ?? 0),
      costUsd: Number(row.cost_usd_total ?? 0),
      pricingSource: pricingSourceOf(row.pricing_source),
      ts: row.last_ts,
    })),
    totals: {
      inputTokens: Number(totals?.input_tokens_total ?? 0),
      outputTokens: Number(totals?.output_tokens_total ?? 0),
      costUsd: Number(totals?.cost_usd_total ?? 0),
      runs: Number(totals?.runs_total ?? 0),
    },
  };
}
