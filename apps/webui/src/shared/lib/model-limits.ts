import type { ProviderPublic } from '@harnesys/studio-shared';

export interface ModelLimits {
  maxOutputTokens?: number;
  contextWindow?: number;
}

export function modelLimits(
  modelId: string | null | undefined,
  providers: ProviderPublic[],
): ModelLimits {
  const model = modelId
    ? providers.flatMap((provider) => provider.models).find((item) => item.id === modelId)
    : undefined;
  const contextWindow =
    model?.contextWindow ??
    model?.context_length ??
    model?.top_provider?.context_length ??
    model?.host?.context_length ??
    model?.host?.top_provider?.context_length;
  const maxOutputTokens =
    model?.top_provider?.max_completion_tokens ?? model?.host?.top_provider?.max_completion_tokens;
  return {
    ...(positiveModelNumber(maxOutputTokens) ? { maxOutputTokens } : {}),
    ...(positiveModelNumber(contextWindow) ? { contextWindow } : {}),
  };
}

function positiveModelNumber(value: number | undefined): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}
