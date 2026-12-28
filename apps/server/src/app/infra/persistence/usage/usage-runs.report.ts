import type { Kysely, Transaction } from 'kysely';
import { sql } from 'kysely';
import type { UsageRunRow, UsageRunsReport } from '../../../domain/usage/usage-port.ts';
import { runOutcomeOf, tokenBreakdownOf } from '../../../domain/usage/usage-port.ts';
import type { OrgDB } from '../schema/org-db.ts';
import { pricingSourceOf, searchPatternOf } from './usage-report.helpers.ts';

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
  q?: string;
}

interface UsageRunQueryRow {
  run_id: string;
  thread_id: string | null;
  workflow_id: string | null;
  workflow_name: string | null;
  agent_id: string | null;
  model: string;
  model_id: string | null;
  purpose: string | null;
  duration_ms: number | string | null;
  pricing_source: string;
  input_tokens_total: number | string | null;
  output_tokens_total: number | string | null;
  cache_read_tokens_total: number | string | null;
  cache_write_tokens_total: number | string | null;
  reasoning_tokens_total: number | string | null;
  cost_usd_total: number | string | null;
  calls: number | string | null;
  status: string | null;
  status_key: string | null;
  node_id: string | null;
  outcome: string | null;
  stop_reason: string | null;
  last_ts: string;
}

interface UsageRunsTotalsRow {
  input_tokens_total: number | string | null;
  output_tokens_total: number | string | null;
  cache_read_tokens_total: number | string | null;
  cache_write_tokens_total: number | string | null;
  reasoning_tokens_total: number | string | null;
  cost_usd_total: number | string | null;
  calls_total: number | string | null;
  runs_total: number | string | null;
  rows_total: number | string | null;
}

function runsFilters(agents: string[] | undefined, models: string[] | undefined) {
  return sql`${
    agents && agents.length > 0
      ? sql`AND usage.agent_id IN (${sql.join(
          agents.map((id) => sql`${id}`),
          sql`, `,
        )})`
      : sql``
  } ${
    models && models.length > 0
      ? sql`AND usage.model IN (${sql.join(
          models.map((model) => sql`${model}`),
          sql`, `,
        )})`
      : sql``
  }`;
}

function resolvedUsageCte(input: RunsReportQuery) {
  return sql`
    WITH resolved AS (
      SELECT
        usage.*,
        coalesce(direct_run.id, agent_run.id) AS workflow_run_id
      FROM usage
      LEFT JOIN workflow_runs AS direct_run
        ON direct_run.org_id = usage.org_id AND direct_run.id = usage.run_id
      LEFT JOIN workflow_step_attempts AS wf_attempt
        ON wf_attempt.org_id = usage.org_id
       AND (
         wf_attempt.child_run_id = usage.run_id
         OR (usage.thread_id IS NOT NULL AND wf_attempt.child_thread_id = usage.thread_id)
       )
      LEFT JOIN workflow_steps AS wf_step
        ON wf_step.org_id = usage.org_id AND wf_step.id = wf_attempt.step_id
      LEFT JOIN workflow_runs AS agent_run
        ON agent_run.org_id = usage.org_id AND agent_run.id = wf_step.run_id
      WHERE usage.org_id = ${input.orgId}
        AND usage.ts >= ${input.from}
        AND usage.ts <= ${input.to}
        AND usage.run_id IS NOT NULL
        ${runsFilters(input.agents, input.models)}
        ${runsSearchFilter(input.q)}
    )
  `;
}

function runsSearchFilter(q: string | undefined) {
  const pattern = searchPatternOf(q);
  if (pattern === null) {
    return sql``;
  }
  return sql`
    AND (
      lower(usage.run_id) LIKE ${pattern}
      OR lower(coalesce(usage.thread_id, '')) LIKE ${pattern}
      OR lower(coalesce(usage.agent_id, '')) LIKE ${pattern}
      OR lower(usage.model) LIKE ${pattern}
      OR lower(usage.purpose) LIKE ${pattern}
      OR lower(usage.kind) LIKE ${pattern}
    )
  `;
}

export async function selectRunsReport(input: RunsReportQuery): Promise<UsageRunsReport> {
  const rows = await sql<UsageRunQueryRow>`
    ${resolvedUsageCte(input)}
    SELECT
      coalesce(r.workflow_run_id, r.run_id) AS run_id,
      max(
        case when r.workflow_run_id is null
          then coalesce(r.thread_id, runs.thread_id)
          else null
        end
      ) AS thread_id,
      max(wf_run.definition_id) AS workflow_id,
      max(wf_def.name) AS workflow_name,
      max(r.agent_id) AS agent_id,
      r.model AS model,
      max(r.model_id) AS model_id,
      case when min(r.purpose) = max(r.purpose) then min(r.purpose) else 'mixed' end AS purpose,
      sum(coalesce(r.duration_ms, 0)) AS duration_ms,
      case when min(r.pricing_source) = max(r.pricing_source) then min(r.pricing_source) else 'mixed' end AS pricing_source,
      sum(r.input_tokens) AS input_tokens_total,
      sum(r.output_tokens) AS output_tokens_total,
      sum(coalesce(r.cache_read_tokens, 0)) AS cache_read_tokens_total,
      sum(coalesce(r.cache_write_tokens, 0)) AS cache_write_tokens_total,
      sum(coalesce(r.reasoning_tokens, 0)) AS reasoning_tokens_total,
      sum(r.cost_usd) AS cost_usd_total,
      count(*) AS calls,
      coalesce(max(wf_run.status), max(runs.status)) AS status,
      max(executions.requested_status) AS status_key,
      max(case when r.workflow_run_id is null then runs.on_node_id else null end) AS node_id,
      max(coalesce(wf_run.outcome, executions.outcome)) AS outcome,
      coalesce(max(wf_run.stop_reason), max(executions.stop_reason), max(runs.stop_reason)) AS stop_reason,
      max(r.ts) AS last_ts
    FROM resolved AS r
    LEFT JOIN runs
      ON runs.org_id = ${input.orgId} AND runs.run_id = r.run_id
    LEFT JOIN (
      SELECT org_id, run_id,
        max(requested_status) AS requested_status,
        max(outcome) AS outcome,
        max(stop_reason) AS stop_reason
      FROM issue_executions
      WHERE org_id = ${input.orgId}
        AND run_id IS NOT NULL
      GROUP BY org_id, run_id
    ) AS executions
      ON executions.org_id = ${input.orgId} AND executions.run_id = r.run_id
    LEFT JOIN workflow_runs AS wf_run
      ON wf_run.org_id = ${input.orgId} AND wf_run.id = r.workflow_run_id
    LEFT JOIN workflow_definitions AS wf_def
      ON wf_def.org_id = ${input.orgId} AND wf_def.id = wf_run.definition_id
    GROUP BY coalesce(r.workflow_run_id, r.run_id), r.model
    ORDER BY max(r.ts) DESC, coalesce(r.workflow_run_id, r.run_id) DESC, r.model DESC
    LIMIT ${input.limit}
    OFFSET ${input.offset}
  `.execute(input.executor);
  const totals = await sql<UsageRunsTotalsRow>`
    ${resolvedUsageCte(input)}
    SELECT
      sum(r.input_tokens) AS input_tokens_total,
      sum(r.output_tokens) AS output_tokens_total,
      sum(coalesce(r.cache_read_tokens, 0)) AS cache_read_tokens_total,
      sum(coalesce(r.cache_write_tokens, 0)) AS cache_write_tokens_total,
      sum(coalesce(r.reasoning_tokens, 0)) AS reasoning_tokens_total,
      sum(r.cost_usd) AS cost_usd_total,
      count(*) AS calls_total,
      count(distinct coalesce(r.workflow_run_id, r.run_id)) AS runs_total,
      count(distinct coalesce(r.workflow_run_id, r.run_id) || '|~|' || r.model) AS rows_total
    FROM resolved AS r
  `.execute(input.executor);
  const total = totals.rows[0];
  const totalsBreakdown = tokenBreakdownOf({
    inputTokens: Number(total?.input_tokens_total ?? 0),
    outputTokens: Number(total?.output_tokens_total ?? 0),
    cacheReadTokens: Number(total?.cache_read_tokens_total ?? 0),
    cacheWriteTokens: Number(total?.cache_write_tokens_total ?? 0),
    reasoningTokens: Number(total?.reasoning_tokens_total ?? 0),
  });
  return {
    rows: rows.rows.map(usageRunRowOf),
    totals: {
      ...totalsBreakdown,
      costUsd: Number(total?.cost_usd_total ?? 0),
      calls: Number(total?.calls_total ?? 0),
      runs: Number(total?.runs_total ?? 0),
    },
    rowsTotal: Number(total?.rows_total ?? 0),
  };
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: flat row mapping with nullish defaults
function usageRunRowOf(row: UsageRunQueryRow): UsageRunRow {
  return {
    runId: row.run_id,
    threadId: row.thread_id,
    workflowId: row.workflow_id ?? null,
    workflowName: row.workflow_name ?? null,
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
  };
}
