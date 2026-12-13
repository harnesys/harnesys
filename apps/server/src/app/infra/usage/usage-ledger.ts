import type { UsageKind, UsagePurpose, UsageStatus } from '@harnesys/contracts';
import type { Kysely, Transaction } from 'kysely';
import type { UsageCost } from '../../application/usage/pricing.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export interface UsageRowInput {
  id: string;
  orgId: string;
  ts: string;
  threadId: string | null;
  userId: string | null;
  agentId: string | null;
  runId: string | null;
  model: string;
  modelId: string | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number | null;
  cacheWriteTokens: number | null;
  reasoningTokens: number | null;
  images: number | null;
  durationMs: number | null;
  kind: UsageKind;
  purpose: UsagePurpose;
  status: UsageStatus;
  cost: UsageCost;
  idempotencyKey: string | null;
}

export async function writeUsageRow(executor: OrgExecutor, input: UsageRowInput): Promise<void> {
  const values = {
    id: input.id,
    org_id: input.orgId,
    ts: input.ts,
    thread_id: input.threadId,
    project_id: null,
    user_id: input.userId,
    agent_id: input.agentId,
    run_id: input.runId,
    model: input.model,
    model_id: input.modelId,
    input_tokens: input.inputTokens,
    output_tokens: input.outputTokens,
    cache_read_tokens: input.cacheReadTokens,
    cache_write_tokens: input.cacheWriteTokens,
    reasoning_tokens: input.reasoningTokens,
    images: input.images,
    duration_ms: input.durationMs,
    kind: input.kind,
    purpose: input.purpose,
    status: input.status,
    cost_usd: input.cost.costUsd,
    pricing_source: input.cost.pricingSource,
    provider_cost_usd: input.cost.providerCostUsd,
    input_price_per_1m: input.cost.prices?.inputPer1M ?? null,
    output_price_per_1m: input.cost.prices?.outputPer1M ?? null,
    cache_read_price_per_1m: input.cost.prices?.cacheReadPer1M ?? null,
    cache_write_price_per_1m: input.cost.prices?.cacheWritePer1M ?? null,
    image_price_usd: input.cost.prices?.perImageUsd ?? null,
    request_price_usd: input.cost.prices?.perRequestUsd ?? null,
    idempotency_key: input.idempotencyKey,
  };
  const insert = executor.insertInto('usage').values(values);
  if (input.idempotencyKey === null) {
    await insert.execute();
    return;
  }
  await insert
    .onConflict((conflict) => conflict.columns(['org_id', 'idempotency_key'] as const).doNothing())
    .execute();
}
