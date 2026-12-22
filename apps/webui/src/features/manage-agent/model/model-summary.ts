import type { ProviderModelPublic } from '@harnesys/studio-shared';
import { formatContextWindow } from '@/entities/agent';
import { formatPricePer1M } from '@/shared/lib/format-price';

export function modelSummary(model: ProviderModelPublic): string {
  const parts: string[] = [];
  if (model.contextWindow) {
    parts.push(`${formatContextWindow(model.contextWindow)} ctx`);
  }
  const maxOut = model.top_provider?.max_completion_tokens;
  if (maxOut) {
    parts.push(`${formatContextWindow(maxOut)} out`);
  }
  if (model.pricing?.prompt !== undefined) {
    parts.push(`in ${formatPricePer1M(model.pricing.prompt)}`);
  }
  if (model.pricing?.completion !== undefined) {
    parts.push(`out ${formatPricePer1M(model.pricing.completion)}`);
  }
  return parts.join(' · ');
}
