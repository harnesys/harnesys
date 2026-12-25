import type { Kysely, RawBuilder, Transaction } from 'kysely';
import { sql } from 'kysely';
import type { UsageGroupRow } from '../../domain/usage/usage-port.ts';
import { runOutcomeOf, tokenBreakdownOf } from '../../domain/usage/usage-port.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

interface UsageRunGroupQueryRow {
  run_id: string;
  status_key: string | null;
  node_id: string | null;
  outcome: string | null;
  stop_reason: string | null;
  status: string | null;
  input_tokens: number | string | null;
  output_tokens: number | string | null;
  cache_read_tokens: number | string | null;
  cache_write_tokens: number | string | null;
  reasoning_tokens: number | string | null;
  cost_usd: number | string | null;
  unpriced: number | string | null;
  zero_priced: number | string | null;
  calls: number | string | null;
  runs: number | string | null;
}

interface UsageIssueGroupQueryRow {
  issue_id: string;
  title: string;
  input_tokens: number | string | null;
  output_tokens: number | string | null;
  cache_read_tokens: number | string | null;
  cache_write_tokens: number | string | null;
  reasoning_tokens: number | string | null;
  cost_usd: number | string | null;
  unpriced: number | string | null;
  zero_priced: number | string | null;
  calls: number | string | null;
  runs: number | string | null;
}

export interface UsageGroupsQuery {
  orgId: string;
  executor: OrgExecutor;
  from: string;
  to: string;
  agents?: string[];
  models?: string[];
}

export async function selectUsageRunGroupRows({
  orgId,
  executor,
  from,
  to,
  agents,
  models,
}: UsageGroupsQuery): Promise<UsageGroupRow[]> {
  const rows = await sql<UsageRunGroupQueryRow>`
    SELECT
      usage.run_id AS run_id,
      max(executions.requested_status) AS status_key,
      max(runs.on_node_id) AS node_id,
      max(executions.outcome) AS outcome,
      coalesce(max(executions.stop_reason), max(runs.stop_reason)) AS stop_reason,
      max(runs.status) AS status,
      sum(usage.input_tokens) AS input_tokens,
      sum(usage.output_tokens) AS output_tokens,
      sum(coalesce(usage.cache_read_tokens, 0)) AS cache_read_tokens,
      sum(coalesce(usage.cache_write_tokens, 0)) AS cache_write_tokens,
      sum(coalesce(usage.reasoning_tokens, 0)) AS reasoning_tokens,
      sum(usage.cost_usd) AS cost_usd,
      sum(case when usage.pricing_source = 'none' and usage.status <> 'error' then 1 else 0 end) AS unpriced,
      sum(case when usage.cost_usd = 0 and usage.pricing_source != 'none' then 1 else 0 end) AS zero_priced,
      count(*) AS calls,
      count(DISTINCT usage.run_id) AS runs
    FROM usage
    LEFT JOIN (
      SELECT org_id, run_id,
        max(requested_status) AS requested_status,
        max(outcome) AS outcome,
        max(stop_reason) AS stop_reason
      FROM issue_executions
      WHERE run_id IS NOT NULL
      GROUP BY org_id, run_id
    ) AS executions
      ON executions.run_id = usage.run_id AND executions.org_id = usage.org_id
    LEFT JOIN runs
      ON runs.run_id = usage.run_id AND runs.org_id = usage.org_id
    WHERE usage.org_id = ${orgId}
      AND usage.ts >= ${from}
      AND usage.ts <= ${to}
      ${usageFilters(agents, models)}
    GROUP BY usage.run_id
    ORDER BY sum(usage.cost_usd) DESC
  `.execute(executor);
  return rows.rows.map((row) => ({
    key: row.run_id,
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
    statusKey: row.status_key,
    nodeId: row.node_id,
    outcome: runOutcomeOf(row.status, row.outcome),
    stopReason: row.stop_reason,
  }));
}

export async function selectUsageIssueGroupRows({
  orgId,
  executor,
  from,
  to,
  agents,
  models,
}: UsageGroupsQuery): Promise<UsageGroupRow[]> {
  const rows = await sql<UsageIssueGroupQueryRow>`
    SELECT
      issues.id AS issue_id,
      issues.title AS title,
      sum(usage.input_tokens) AS input_tokens,
      sum(usage.output_tokens) AS output_tokens,
      sum(coalesce(usage.cache_read_tokens, 0)) AS cache_read_tokens,
      sum(coalesce(usage.cache_write_tokens, 0)) AS cache_write_tokens,
      sum(coalesce(usage.reasoning_tokens, 0)) AS reasoning_tokens,
      sum(usage.cost_usd) AS cost_usd,
      sum(case when usage.pricing_source = 'none' and usage.status <> 'error' then 1 else 0 end) AS unpriced,
      sum(case when usage.cost_usd = 0 and usage.pricing_source != 'none' then 1 else 0 end) AS zero_priced,
      count(*) AS calls,
      count(DISTINCT usage.run_id) AS runs
    FROM usage
    INNER JOIN (
      SELECT DISTINCT org_id, issue_id, run_id
      FROM issue_executions
      WHERE run_id IS NOT NULL
    ) AS executions
      ON executions.run_id = usage.run_id AND executions.org_id = usage.org_id
    INNER JOIN issues
      ON issues.id = executions.issue_id AND issues.org_id = usage.org_id
    WHERE usage.org_id = ${orgId}
      AND usage.ts >= ${from}
      AND usage.ts <= ${to}
      ${usageFilters(agents, models)}
    GROUP BY issues.id, issues.title
    ORDER BY sum(usage.cost_usd) DESC
  `.execute(executor);
  return rows.rows.map((row) => ({
    key: row.issue_id,
    label: row.title,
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

interface UsageWorkflowGroupQueryRow {
  workflow_id: string;
  workflow_name: string;
  input_tokens: number | string | null;
  output_tokens: number | string | null;
  cache_read_tokens: number | string | null;
  cache_write_tokens: number | string | null;
  reasoning_tokens: number | string | null;
  cost_usd: number | string | null;
  unpriced: number | string | null;
  zero_priced: number | string | null;
  calls: number | string | null;
  runs: number | string | null;
}

export async function selectUsageWorkflowGroupRows({
  orgId,
  executor,
  from,
  to,
  agents,
  models,
}: UsageGroupsQuery): Promise<UsageGroupRow[]> {
  const rows = await sql<UsageWorkflowGroupQueryRow>`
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
      WHERE usage.org_id = ${orgId}
        AND usage.ts >= ${from}
        AND usage.ts <= ${to}
        ${usageFilters(agents, models)}
    )
    SELECT
      wf_def.id AS workflow_id,
      wf_def.name AS workflow_name,
      sum(r.input_tokens) AS input_tokens,
      sum(r.output_tokens) AS output_tokens,
      sum(coalesce(r.cache_read_tokens, 0)) AS cache_read_tokens,
      sum(coalesce(r.cache_write_tokens, 0)) AS cache_write_tokens,
      sum(coalesce(r.reasoning_tokens, 0)) AS reasoning_tokens,
      sum(r.cost_usd) AS cost_usd,
      sum(case when r.pricing_source = 'none' and r.status <> 'error' then 1 else 0 end) AS unpriced,
      sum(case when r.cost_usd = 0 and r.pricing_source != 'none' then 1 else 0 end) AS zero_priced,
      count(*) AS calls,
      count(DISTINCT r.workflow_run_id) AS runs
    FROM resolved AS r
    INNER JOIN workflow_runs AS wf_run
      ON wf_run.org_id = ${orgId} AND wf_run.id = r.workflow_run_id
    INNER JOIN workflow_definitions AS wf_def
      ON wf_def.org_id = ${orgId} AND wf_def.id = wf_run.definition_id
    WHERE r.workflow_run_id IS NOT NULL
    GROUP BY wf_def.id, wf_def.name
    ORDER BY sum(r.cost_usd) DESC
  `.execute(executor);
  return rows.rows.map((row) => ({
    key: row.workflow_id,
    label: row.workflow_name,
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

export function usageFilters(
  agents: string[] | undefined,
  models: string[] | undefined,
): RawBuilder<unknown> {
  const clauses: RawBuilder<unknown>[] = [];
  if (agents && agents.length > 0) {
    clauses.push(
      sql`AND usage.agent_id IN (${sql.join(
        agents.map((id) => sql`${id}`),
        sql`, `,
      )})`,
    );
  }
  if (models && models.length > 0) {
    clauses.push(
      sql`AND usage.model IN (${sql.join(
        models.map((model) => sql`${model}`),
        sql`, `,
      )})`,
    );
  }
  return sql.join(clauses, sql` `);
}
