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

export async function prepareUsageEvents(
  executor: OrgExecutor,
  orgId: string,
  runId: string,
  _threadId: string,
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
      agentId: event.agentId ?? run.agentId,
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
    return { costUsd: 0, pricingSource: 'none' };
  }
}

async function recordUsage(
  executor: OrgExecutor,
  input: {
    runId: string;
    orgId: string;
    agentId: string | null;
    model: string;
    modelId: string | null;
    usage: NormalizedUsage;
    cost: UsageCost;
  },
): Promise<void> {
  try {
    await executor
      .insertInto('usage')
      .values({
        id: crypto.randomUUID(),
        org_id: input.orgId,
        ts: new Date().toISOString(),
        project_id: null,
        agent_id: input.agentId,
        run_id: input.runId,
        model: input.model,
        model_id: input.modelId,
        input_tokens: input.usage.inputTokens,
        output_tokens: input.usage.outputTokens,
        cache_read_tokens: input.usage.cacheReadTokens,
        cache_write_tokens: input.usage.cacheWriteTokens,
        reasoning_tokens: input.usage.reasoningTokens,
        images: input.usage.images,
        cost_usd: input.cost.costUsd,
        pricing_source: input.cost.pricingSource,
      })
      .execute();
  } catch {
    // usage recording is best-effort
  }
}

async function runOf(
  executor: OrgExecutor,
  orgId: string,
  runId: string,
): Promise<{ agentId: string | null; orgId: string }> {
  const run = await executor
    .selectFrom('runs')
    .select(['agent_id', 'org_id'])
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .executeTakeFirst();
  return { agentId: run?.agent_id ?? null, orgId: run?.org_id ?? orgId };
}
