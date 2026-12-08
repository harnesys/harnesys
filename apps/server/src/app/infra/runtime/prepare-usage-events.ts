import type { PendingSessionEvent } from 'harnesys';
import { type Kysely, type Transaction } from 'kysely';
import {
  type NormalizedUsage,
  normalizeUsage,
  priceUsage,
  type UsageCost,
} from '../../application/usage/pricing.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { usagePriceSources } from './usage-price-source.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

interface RunAttribution {
  agentId: string | null;
  userId: string | null;
  threadId: string | null;
  purpose: string | null;
}

export async function prepareUsageEvents(
  executor: OrgExecutor,
  orgId: string,
  runId: string,
  threadId: string,
  events: PendingSessionEvent[],
): Promise<PendingSessionEvent[]> {
  if (!events.some((event) => event.type === 'model.usage')) {
    return events;
  }
  const run = await runOf(executor, orgId, runId);
  const prepared: PendingSessionEvent[] = [];
  for (const event of events) {
    if (event.type !== 'model.usage') {
      prepared.push(event);
      continue;
    }
    const usage = normalizeUsage(event.usage);
    const model = event.usage.model ?? '';
    const modelId = event.usage.modelId ?? null;
    const cost = await costOf(executor, {
      orgId: run.orgId,
      model,
      modelId,
      usage,
    });
    await recordUsage(executor, {
      runId,
      orgId: run.orgId,
      run,
      threadId,
      event,
      model,
      modelId,
      usage,
      cost,
    });
    prepared.push({ ...event, costUsd: cost.costUsd, pricingSource: cost.pricingSource });
  }
  return prepared;
}

async function costOf(
  executor: OrgExecutor,
  input: { orgId: string; model: string; modelId: string | null; usage: NormalizedUsage },
): Promise<UsageCost> {
  try {
    const sources = await usagePriceSources(executor, input.orgId, {
      model: input.model,
      modelId: input.modelId,
    });
    return priceUsage({
      usage: input.usage,
      catalogPricing: sources.catalogPricing,
      override: sources.override,
    });
  } catch {
    return { costUsd: 0, pricingSource: 'none', providerCostUsd: null, prices: null };
  }
}

async function recordUsage(
  executor: OrgExecutor,
  input: {
    runId: string;
    orgId: string;
    run: RunAttribution & { orgId: string };
    threadId: string;
    event: Extract<PendingSessionEvent, { type: 'model.usage' }>;
    model: string;
    modelId: string | null;
    usage: NormalizedUsage;
    cost: UsageCost;
  },
): Promise<void> {
  try {
    const requestKind = input.event.origin === 'memory' ? 'memory' : (input.run.purpose ?? 'chat');
    const idempotencyKey = idempotencyKeyOf(input.runId, input.event);
    const values = {
      id: crypto.randomUUID(),
      org_id: input.orgId,
      ts: input.event.usage.startedAt ?? new Date().toISOString(),
      thread_id: input.run.threadId ?? input.threadId,
      project_id: null,
      user_id: input.run.userId,
      agent_id: input.event.agentId ?? input.run.agentId,
      run_id: input.runId,
      model: input.model,
      model_id: input.modelId,
      input_tokens: input.usage.inputTokens,
      output_tokens: input.usage.outputTokens,
      cache_read_tokens: input.usage.cacheReadTokens,
      cache_write_tokens: input.usage.cacheWriteTokens,
      reasoning_tokens: input.usage.reasoningTokens,
      images: input.usage.images,
      duration_ms: input.event.usage.durationMs ?? null,
      request_kind: requestKind,
      cost_usd: input.cost.costUsd,
      pricing_source: input.cost.pricingSource,
      provider_cost_usd: input.cost.providerCostUsd,
      input_price_per_1m: input.cost.prices?.inputPer1M ?? null,
      output_price_per_1m: input.cost.prices?.outputPer1M ?? null,
      cache_read_price_per_1m: input.cost.prices?.cacheReadPer1M ?? null,
      cache_write_price_per_1m: input.cost.prices?.cacheWritePer1M ?? null,
      image_price_usd: input.cost.prices?.perImageUsd ?? null,
      request_price_usd: input.cost.prices?.perRequestUsd ?? null,
      idempotency_key: idempotencyKey,
    };
    const insert = executor.insertInto('usage').values(values);
    if (idempotencyKey !== null) {
      await insert
        .onConflict((conflict) =>
          conflict.columns(['org_id', 'idempotency_key'] as const).doNothing(),
        )
        .execute();
      return;
    }
    await insert.execute();
  } catch {
    // usage recording is best-effort
  }
}

function idempotencyKeyOf(
  runId: string,
  event: Extract<PendingSessionEvent, { type: 'model.usage' }> & {
    clientEventId?: string;
    engSeq?: number;
  },
): string | null {
  if (event.engSeq !== undefined) {
    return `${runId}:eng:${event.engSeq}`;
  }
  if (event.clientEventId !== undefined) {
    return `${runId}:client:${event.clientEventId}`;
  }
  const seq = (event as { seq?: number }).seq;
  if (seq !== undefined && seq > 0) {
    return `${runId}:seq:${seq}`;
  }
  return null;
}

async function runOf(
  executor: OrgExecutor,
  orgId: string,
  runId: string,
): Promise<RunAttribution & { orgId: string }> {
  const run = await executor
    .selectFrom('runs')
    .select(['agent_id', 'started_by_user_id', 'thread_id', 'purpose', 'org_id'])
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .executeTakeFirst();
  return {
    agentId: run?.agent_id ?? null,
    userId: run?.started_by_user_id ?? null,
    threadId: run?.thread_id ?? null,
    purpose: run?.purpose ?? null,
    orgId: run?.org_id ?? orgId,
  };
}
