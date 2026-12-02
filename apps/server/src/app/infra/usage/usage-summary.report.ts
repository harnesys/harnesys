import type { Kysely, Transaction } from 'kysely';
import { sql } from 'kysely';
import type { UsageSummary } from '../../domain/usage/usage-port.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

interface UsageModelRow {
  model: string;
  input_tokens_total: number | string | null;
  output_tokens_total: number | string | null;
  cost_usd_total: number | string | null;
}

const modelAggregate = [
  sql<string>`usage.model`.as('model'),
  sql<number | string | null>`sum(usage.input_tokens)`.as('input_tokens_total'),
  sql<number | string | null>`sum(usage.output_tokens)`.as('output_tokens_total'),
  sql<number | string | null>`sum(usage.cost_usd)`.as('cost_usd_total'),
];

export async function selectUsageSummary(
  executor: OrgExecutor,
  orgId: string,
  request: { threadId?: string; since?: string },
): Promise<UsageSummary> {
  const rows =
    request.threadId !== undefined
      ? await selectThreadSummary(executor, orgId, request.threadId, request.since)
      : await selectOrgSummary(executor, orgId, request.since);
  const byModel = rows
    .map((row) => ({
      model: row.model,
      inputTokens: Number(row.input_tokens_total ?? 0),
      outputTokens: Number(row.output_tokens_total ?? 0),
      costUsd: Number(row.cost_usd_total ?? 0),
    }))
    .sort((a, b) => b.costUsd - a.costUsd);
  return {
    inputTokens: byModel.reduce((acc, row) => acc + row.inputTokens, 0),
    outputTokens: byModel.reduce((acc, row) => acc + row.outputTokens, 0),
    costUsd: byModel.reduce((acc, row) => acc + row.costUsd, 0),
    byModel,
  };
}

async function selectOrgSummary(
  executor: OrgExecutor,
  orgId: string,
  since: string | undefined,
): Promise<UsageModelRow[]> {
  const query = executor
    .selectFrom('usage')
    .select(modelAggregate)
    .where('usage.org_id', '=', orgId);
  const filtered = since === undefined ? query : query.where('usage.ts', '>=', since);
  return await filtered.groupBy('usage.model').execute();
}

async function selectThreadSummary(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
  since: string | undefined,
): Promise<UsageModelRow[]> {
  const query = executor
    .selectFrom('usage')
    .innerJoin('runs', (join) =>
      join.onRef('runs.run_id', '=', 'usage.run_id').on('runs.org_id', '=', orgId),
    )
    .select(modelAggregate)
    .where('usage.org_id', '=', orgId)
    .where('runs.thread_id', '=', threadId);
  const filtered = since === undefined ? query : query.where('usage.ts', '>=', since);
  return await filtered.groupBy('usage.model').execute();
}
