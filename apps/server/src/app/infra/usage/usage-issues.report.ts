import type { Kysely, Transaction } from 'kysely';
import { sql } from 'kysely';
import type { UsageIssuesReport } from '../../domain/usage/usage-port.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

interface IssueUsageRow {
  issue_id: string;
  title: string;
  status_key: string;
  agents: string | null;
  input_tokens: number | string | null;
  output_tokens: number | string | null;
  cache_read_tokens: number | string | null;
  cache_write_tokens: number | string | null;
  cost_usd: number | string | null;
  runs: number | string | null;
  last_ts: string;
}

interface IssueUsageTotalsRow {
  input_tokens: number | string | null;
  output_tokens: number | string | null;
  cost_usd: number | string | null;
  runs: number | string | null;
}

export async function selectIssuesReport(
  executor: OrgExecutor,
  orgId: string,
  from: string,
  to: string,
  limit: number,
): Promise<UsageIssuesReport> {
  const rows = await sql<IssueUsageRow>`
    SELECT
      issues.id AS issue_id,
      issues.title AS title,
      issues.status_key AS status_key,
      group_concat(DISTINCT usage.agent_id) AS agents,
      sum(usage.input_tokens) AS input_tokens,
      sum(usage.output_tokens) AS output_tokens,
      sum(coalesce(usage.cache_read_tokens, 0)) AS cache_read_tokens,
      sum(coalesce(usage.cache_write_tokens, 0)) AS cache_write_tokens,
      sum(usage.cost_usd) AS cost_usd,
      count(DISTINCT usage.run_id) AS runs,
      max(usage.ts) AS last_ts
    FROM usage
    INNER JOIN issue_executions ON usage.run_id = issue_executions.run_id
    INNER JOIN issues ON issue_executions.issue_id = issues.id
    WHERE usage.org_id = ${orgId}
      AND usage.ts >= ${from}
      AND usage.ts <= ${to}
      AND usage.run_id IS NOT NULL
    GROUP BY issues.id
    ORDER BY sum(usage.cost_usd) DESC
    LIMIT ${limit}
  `.execute(executor);
  const totals = await sql<IssueUsageTotalsRow>`
    SELECT
      sum(input_tokens) AS input_tokens,
      sum(output_tokens) AS output_tokens,
      sum(cost_usd) AS cost_usd,
      sum(runs) AS runs
    FROM (
      SELECT
        issues.id AS issue_id,
        sum(usage.input_tokens) AS input_tokens,
        sum(usage.output_tokens) AS output_tokens,
        sum(usage.cost_usd) AS cost_usd,
        count(DISTINCT usage.run_id) AS runs
      FROM usage
      INNER JOIN issue_executions ON usage.run_id = issue_executions.run_id
      INNER JOIN issues ON issue_executions.issue_id = issues.id
      WHERE usage.org_id = ${orgId}
        AND usage.ts >= ${from}
        AND usage.ts <= ${to}
        AND usage.run_id IS NOT NULL
      GROUP BY issues.id
    ) AS issue_usage
  `.execute(executor);
  const totalRow = totals.rows[0];
  return {
    rows: rows.rows.map((row) => ({
      issueId: row.issue_id,
      title: row.title,
      statusKey: row.status_key,
      agents: row.agents === null ? [] : row.agents.split(',').filter((id) => id.length > 0),
      inputTokens: Number(row.input_tokens ?? 0),
      outputTokens: Number(row.output_tokens ?? 0),
      cacheReadTokens: Number(row.cache_read_tokens ?? 0),
      cacheWriteTokens: Number(row.cache_write_tokens ?? 0),
      costUsd: Number(row.cost_usd ?? 0),
      runs: Number(row.runs ?? 0),
      lastTs: row.last_ts,
    })),
    totals: {
      inputTokens: Number(totalRow?.input_tokens ?? 0),
      outputTokens: Number(totalRow?.output_tokens ?? 0),
      costUsd: Number(totalRow?.cost_usd ?? 0),
      runs: Number(totalRow?.runs ?? 0),
    },
  };
}
