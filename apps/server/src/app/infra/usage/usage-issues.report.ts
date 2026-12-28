import type { Kysely, RawBuilder, Transaction } from 'kysely';
import { sql } from 'kysely';
import type { UsageIssuesReport } from '../../domain/usage/usage-port.ts';
import { tokenBreakdownOf } from '../../domain/usage/usage-port.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import {
  agentListExpressionOf,
  searchPatternOf,
} from '../persistence/usage/usage-report.helpers.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

interface IssueUsageRow {
  issue_id: string;
  board_id: string | null;
  title: string;
  status_key: string;
  agents: string | null;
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
  last_ts: string;
}

interface IssueUsageTotalsRow {
  input_tokens: number | string | null;
  output_tokens: number | string | null;
  cache_read_tokens: number | string | null;
  cache_write_tokens: number | string | null;
  reasoning_tokens: number | string | null;
  cost_usd: number | string | null;
  calls: number | string | null;
  runs: number | string | null;
  rows_total: number | string | null;
}

export interface IssuesReportQuery {
  executor: OrgExecutor;
  orgId: string;
  session: OrgSession;
  from: string;
  to: string;
  limit: number;
  offset: number;
  agents?: string[];
  models?: string[];
  q?: string;
}

export async function selectIssuesReport({
  executor,
  orgId,
  session,
  from,
  to,
  limit,
  offset,
  agents,
  models,
  q,
}: IssuesReportQuery): Promise<UsageIssuesReport> {
  const agentsExpression = agentListExpressionOf(session);
  const filters = issueFilters(agents, models, q);
  const rows = await sql<IssueUsageRow>`
    SELECT
      issues.id AS issue_id,
      issues.board_id AS board_id,
      issues.title AS title,
      issues.status_key AS status_key,
      ${agentsExpression} AS agents,
      sum(usage.input_tokens) AS input_tokens,
      sum(usage.output_tokens) AS output_tokens,
      sum(coalesce(usage.cache_read_tokens, 0)) AS cache_read_tokens,
      sum(coalesce(usage.cache_write_tokens, 0)) AS cache_write_tokens,
      sum(coalesce(usage.reasoning_tokens, 0)) AS reasoning_tokens,
      sum(usage.cost_usd) AS cost_usd,
      sum(case when usage.pricing_source = 'none' and usage.status <> 'error' then 1 else 0 end) AS unpriced,
      sum(case when usage.cost_usd = 0 and usage.pricing_source != 'none' then 1 else 0 end) AS zero_priced,
      count(*) AS calls,
      count(DISTINCT usage.run_id) AS runs,
      max(usage.ts) AS last_ts
    FROM usage
    INNER JOIN (
      SELECT DISTINCT org_id, issue_id, run_id
      FROM issue_executions
      WHERE org_id = ${orgId}
        AND run_id IS NOT NULL
    ) AS executions
      ON executions.run_id = usage.run_id AND executions.org_id = usage.org_id
    INNER JOIN issues
      ON issues.id = executions.issue_id AND issues.org_id = usage.org_id
    WHERE usage.org_id = ${orgId}
      AND usage.ts >= ${from}
      AND usage.ts <= ${to}
      ${filters}
    GROUP BY issues.id, issues.board_id, issues.title, issues.status_key
    ORDER BY sum(usage.cost_usd) DESC
    LIMIT ${limit}
    OFFSET ${offset}
  `.execute(executor);
  const totals = await sql<IssueUsageTotalsRow>`
    SELECT
      sum(input_tokens) AS input_tokens,
      sum(output_tokens) AS output_tokens,
      sum(cache_read_tokens) AS cache_read_tokens,
      sum(cache_write_tokens) AS cache_write_tokens,
      sum(reasoning_tokens) AS reasoning_tokens,
      sum(cost_usd) AS cost_usd,
      sum(calls) AS calls,
      sum(runs) AS runs,
      count(*) AS rows_total
    FROM (
      SELECT
        issues.id AS issue_id,
        sum(usage.input_tokens) AS input_tokens,
        sum(usage.output_tokens) AS output_tokens,
        sum(coalesce(usage.cache_read_tokens, 0)) AS cache_read_tokens,
        sum(coalesce(usage.cache_write_tokens, 0)) AS cache_write_tokens,
        sum(coalesce(usage.reasoning_tokens, 0)) AS reasoning_tokens,
        sum(usage.cost_usd) AS cost_usd,
        count(*) AS calls,
        count(DISTINCT usage.run_id) AS runs
      FROM usage
      INNER JOIN (
        SELECT DISTINCT org_id, issue_id, run_id
        FROM issue_executions
        WHERE org_id = ${orgId}
          AND run_id IS NOT NULL
      ) AS executions
        ON executions.run_id = usage.run_id AND executions.org_id = usage.org_id
      INNER JOIN issues
        ON issues.id = executions.issue_id AND issues.org_id = usage.org_id
      WHERE usage.org_id = ${orgId}
        AND usage.ts >= ${from}
        AND usage.ts <= ${to}
        ${filters}
      GROUP BY issues.id, issues.board_id, issues.title, issues.status_key
    ) AS issue_usage
  `.execute(executor);
  const totalRow = totals.rows[0];
  const totalBreakdown = tokenBreakdownOf({
    inputTokens: Number(totalRow?.input_tokens ?? 0),
    outputTokens: Number(totalRow?.output_tokens ?? 0),
    cacheReadTokens: Number(totalRow?.cache_read_tokens ?? 0),
    cacheWriteTokens: Number(totalRow?.cache_write_tokens ?? 0),
    reasoningTokens: Number(totalRow?.reasoning_tokens ?? 0),
  });
  return {
    rows: rows.rows.map((row) => ({
      issueId: row.issue_id,
      boardId: row.board_id,
      title: row.title,
      statusKey: row.status_key,
      agents: row.agents === null ? [] : row.agents.split(',').filter((id) => id.length > 0),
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
      lastTs: row.last_ts,
    })),
    totals: {
      ...totalBreakdown,
      costUsd: Number(totalRow?.cost_usd ?? 0),
      calls: Number(totalRow?.calls ?? 0),
      runs: Number(totalRow?.runs ?? 0),
    },
    rowsTotal: Number(totalRow?.rows_total ?? 0),
  };
}

function issueFilters(
  agents: string[] | undefined,
  models: string[] | undefined,
  q: string | undefined,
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
  const pattern = searchPatternOf(q);
  if (pattern !== null) {
    clauses.push(sql`AND (
      lower(issues.title) LIKE ${pattern}
      OR lower(issues.id) LIKE ${pattern}
      OR lower(issues.status_key) LIKE ${pattern}
    )`);
  }
  return sql.join(clauses, sql` `);
}
