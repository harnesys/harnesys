import type { Kysely, Transaction } from 'kysely';
import { sql } from 'kysely';
import type { UsageRunCost } from '../../domain/usage/usage-port.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export interface UsageRunCostQuery {
  orgId: string;
  executor: OrgExecutor;
  runIds: string[];
}

export async function selectRunTokens(input: {
  orgId: string;
  executor: OrgExecutor;
  runId: string;
}): Promise<number> {
  const result = await input.executor
    .selectFrom('usage')
    .select(sql<number | string | null>`sum(usage.input_tokens + usage.output_tokens)`.as('total'))
    .where('org_id', '=', input.orgId)
    .where('run_id', '=', input.runId)
    .executeTakeFirst();
  return Number(result?.total ?? 0);
}

export async function selectSumCostUsd(input: {
  orgId: string;
  executor: OrgExecutor;
  runIds: string[];
}): Promise<number> {
  const result = await input.executor
    .selectFrom('usage')
    .select(sql<number | string | null>`sum(usage.cost_usd)`.as('total'))
    .where('org_id', '=', input.orgId)
    .where('run_id', 'in', input.runIds)
    .executeTakeFirst();
  return Number(result?.total ?? 0);
}

export async function selectRunCosts({
  orgId,
  executor,
  runIds,
}: UsageRunCostQuery): Promise<UsageRunCost[]> {
  const rows = await executor
    .selectFrom('usage')
    .select(['usage.run_id', sql<number | string | null>`sum(usage.cost_usd)`.as('cost_usd')])
    .where('org_id', '=', orgId)
    .where('run_id', 'in', runIds)
    .where('run_id', 'is not', null)
    .groupBy('usage.run_id')
    .execute();
  return rows.flatMap((row) =>
    row.run_id === null ? [] : [{ runId: row.run_id, costUsd: Number(row.cost_usd ?? 0) }],
  );
}
