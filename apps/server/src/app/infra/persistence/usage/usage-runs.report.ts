import type { Kysely, Transaction } from 'kysely';
import { sql } from 'kysely';
import type { UsageRunsReport } from '../../../domain/usage/usage-port.ts';
import { runOutcomeOf, tokenBreakdownOf } from '../../../domain/usage/usage-port.ts';
import type { OrgDB } from '../schema/org-db.ts';
import { pricingSourceOf } from './usage-report.helpers.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export interface RunsReportQuery {
  executor: OrgExecutor;
  orgId: string;
  from: string;
  to: string;
  limit: number;
  offset: number;
  agents?: string[];
  models?: string[];
}

export async function selectRunsReport({
  executor,
  orgId,
  from,
  to,
  limit,
  offset,
  agents,
  models,
}: RunsReportQuery): Promise<UsageRunsReport> {
  const executions = executor
    .selectFrom('issue_executions')
    .select([
      'org_id',
      'run_id',
      sql<string | null>`max(requested_status)`.as('requested_status'),
      sql<string | null>`max(outcome)`.as('outcome'),
      sql<string | null>`max(stop_reason)`.as('stop_reason'),
    ])
    .where('run_id', 'is not', null)
    .groupBy(['org_id', 'run_id']);
  const joined = executor
    .selectFrom('usage')
    .leftJoin('runs', (join) =>
      join.onRef('runs.run_id', '=', 'usage.run_id').on('runs.org_id', '=', orgId),
    )
    .leftJoin(executions.as('executions'), (join) =>
      join
        .onRef('executions.run_id', '=', 'usage.run_id')
        .onRef('executions.org_id', '=', 'usage.org_id'),
    )
    .where('usage.org_id', '=', orgId)
    .where('usage.ts', '>=', from)
    .where('usage.ts', '<=', to)
    .where('usage.run_id', 'is not', null);
  const filtered = (() => {
    let next = joined;
    if (agents && agents.length > 0) {
      next = next.where('usage.agent_id', 'in', agents);
    }
    if (models && models.length > 0) {
      next = next.where('usage.model', 'in', models);
    }
    return next;
  })();
  const rows = await filtered
    .select([
      sql<string>`usage.run_id`.as('run_id'),
      sql<string>`usage.model`.as('model'),
      sql<string | null>`max(coalesce(usage.thread_id, runs.thread_id))`.as('thread_id'),
      sql<string | null>`max(usage.agent_id)`.as('agent_id'),
      sql<string | null>`max(usage.model_id)`.as('model_id'),
      sql<string>`case when min(usage.purpose) = max(usage.purpose) then min(usage.purpose) else 'mixed' end`.as(
        'purpose',
      ),
      sql<number | string | null>`sum(coalesce(usage.duration_ms, 0))`.as('duration_ms'),
      sql<string>`case when min(usage.pricing_source) = max(usage.pricing_source) then min(usage.pricing_source) else 'mixed' end`.as(
        'pricing_source',
      ),
      sql<number | string | null>`sum(usage.input_tokens)`.as('input_tokens_total'),
      sql<number | string | null>`sum(usage.output_tokens)`.as('output_tokens_total'),
      sql<number | string | null>`sum(coalesce(usage.cache_read_tokens, 0))`.as(
        'cache_read_tokens_total',
      ),
      sql<number | string | null>`sum(coalesce(usage.cache_write_tokens, 0))`.as(
        'cache_write_tokens_total',
      ),
      sql<number | string | null>`sum(coalesce(usage.reasoning_tokens, 0))`.as(
        'reasoning_tokens_total',
      ),
      sql<number | string | null>`sum(usage.cost_usd)`.as('cost_usd_total'),
      sql<number | string | null>`count(*)`.as('calls'),
      sql<string | null>`max(runs.status)`.as('status'),
      sql<string | null>`max(executions.requested_status)`.as('status_key'),
      sql<string | null>`max(runs.on_node_id)`.as('node_id'),
      sql<string | null>`max(executions.outcome)`.as('outcome'),
      sql<string | null>`coalesce(max(executions.stop_reason), max(runs.stop_reason))`.as(
        'stop_reason',
      ),
      sql<string>`max(usage.ts)`.as('last_ts'),
    ])
    .groupBy(['usage.run_id', 'usage.model'])
    .orderBy(sql`max(usage.ts) desc`)
    .orderBy('usage.run_id', 'desc')
    .orderBy('usage.model', 'desc')
    .limit(limit)
    .offset(offset)
    .execute();
  const totalsBase = executor
    .selectFrom('usage')
    .where('usage.org_id', '=', orgId)
    .where('usage.ts', '>=', from)
    .where('usage.ts', '<=', to)
    .where('usage.run_id', 'is not', null);
  const totalsFiltered = (() => {
    let next = totalsBase;
    if (agents && agents.length > 0) {
      next = next.where('usage.agent_id', 'in', agents);
    }
    if (models && models.length > 0) {
      next = next.where('usage.model', 'in', models);
    }
    return next;
  })();
  const totals = await totalsFiltered
    .select([
      sql<number | string | null>`sum(usage.input_tokens)`.as('input_tokens_total'),
      sql<number | string | null>`sum(usage.output_tokens)`.as('output_tokens_total'),
      sql<number | string | null>`sum(coalesce(usage.cache_read_tokens, 0))`.as(
        'cache_read_tokens_total',
      ),
      sql<number | string | null>`sum(coalesce(usage.cache_write_tokens, 0))`.as(
        'cache_write_tokens_total',
      ),
      sql<number | string | null>`sum(coalesce(usage.reasoning_tokens, 0))`.as(
        'reasoning_tokens_total',
      ),
      sql<number | string | null>`sum(usage.cost_usd)`.as('cost_usd_total'),
      sql<number | string | null>`count(*)`.as('calls_total'),
      sql<number | string | null>`count(distinct usage.run_id)`.as('runs_total'),
      sql<number | string | null>`count(distinct usage.run_id || '|~|' || usage.model)`.as(
        'rows_total',
      ),
    ])
    .executeTakeFirst();
  const totalsBreakdown = tokenBreakdownOf({
    inputTokens: Number(totals?.input_tokens_total ?? 0),
    outputTokens: Number(totals?.output_tokens_total ?? 0),
    cacheReadTokens: Number(totals?.cache_read_tokens_total ?? 0),
    cacheWriteTokens: Number(totals?.cache_write_tokens_total ?? 0),
    reasoningTokens: Number(totals?.reasoning_tokens_total ?? 0),
  });
  return {
    rows: rows.map((row) => ({
      runId: row.run_id,
      threadId: row.thread_id,
      agentId: row.agent_id,
      model: row.model,
      modelId: row.model_id,
      purpose: row.purpose,
      durationMs: Number(row.duration_ms ?? 0),
      ...tokenBreakdownOf({
        inputTokens: Number(row.input_tokens_total ?? 0),
        outputTokens: Number(row.output_tokens_total ?? 0),
        cacheReadTokens: Number(row.cache_read_tokens_total ?? 0),
        cacheWriteTokens: Number(row.cache_write_tokens_total ?? 0),
        reasoningTokens: Number(row.reasoning_tokens_total ?? 0),
      }),
      costUsd: Number(row.cost_usd_total ?? 0),
      pricingSource: pricingSourceOf(row.pricing_source),
      calls: Number(row.calls ?? 0),
      status: row.status ?? null,
      statusKey: row.status_key ?? null,
      nodeId: row.node_id ?? null,
      outcome: runOutcomeOf(row.status ?? null, row.outcome ?? null),
      stopReason: row.stop_reason ?? null,
      ts: row.last_ts,
    })),
    totals: {
      ...totalsBreakdown,
      costUsd: Number(totals?.cost_usd_total ?? 0),
      calls: Number(totals?.calls_total ?? 0),
      runs: Number(totals?.runs_total ?? 0),
    },
    rowsTotal: Number(totals?.rows_total ?? 0),
  };
}
