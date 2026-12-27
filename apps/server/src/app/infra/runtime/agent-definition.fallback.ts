import { AgentFallbackSchema } from '@harnesys/contracts';
import type { AgentModelRef } from 'harnesys';

export function fallbackFromConfig(
  config: Record<string, unknown>,
  onWarning?: (reason: string) => void,
): AgentModelRef[] | undefined {
  const raw = config.fallbackJson !== undefined ? config.fallbackJson : config.fallback;
  if (raw === undefined || raw === null) {
    return undefined;
  }
  const parsed = AgentFallbackSchema.safeParse(raw);
  if (parsed.success) {
    return parsed.data;
  }
  onWarning?.(`fallback config ignored: ${parsed.error.issues[0]?.message ?? 'invalid'}`);
  return undefined;
}
