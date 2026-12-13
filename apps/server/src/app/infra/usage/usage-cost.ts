import type { Kysely, Transaction } from 'kysely';
import { normalizeUsage, priceUsage, type UsageCost } from '../../application/usage/pricing.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { usagePriceSources } from '../runtime/usage-price-source.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export async function costOfUsage(
  executor: OrgExecutor,
  input: { orgId: string; model: string; modelId: string | null; usage: unknown },
): Promise<UsageCost> {
  try {
    const sources = await usagePriceSources(executor, input.orgId, {
      model: input.model,
      modelId: input.modelId,
    });
    return priceUsage({
      usage: normalizeUsage(input.usage),
      catalogPricing: sources.catalogPricing,
      override: sources.override,
    });
  } catch {
    return { costUsd: 0, pricingSource: 'none', providerCostUsd: null, prices: null };
  }
}
