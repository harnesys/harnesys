import { cacheHitRatio, cacheMissTokens, formatTokenCount } from '@/entities/session';

interface CacheEfficiencyProps {
  cacheReadTokens: number;
  cacheWriteTokens?: number;
  promptTokens: number;
  scope: string;
}

export function CacheEfficiency({
  cacheReadTokens,
  cacheWriteTokens,
  promptTokens,
  scope,
}: CacheEfficiencyProps) {
  if (promptTokens <= 0) {
    return null;
  }
  const ratio = cacheHitRatio({ promptTokens, cacheReadTokens });
  const rawPercent = ratio * 100;
  const label =
    rawPercent > 0 && rawPercent < 100 && rawPercent >= 99.5
      ? `${(Math.floor(rawPercent * 10) / 10).toFixed(1)}`
      : String(Math.round(rawPercent));
  const missTokens = cacheMissTokens({ promptTokens, cacheReadTokens, cacheWriteTokens });
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5"
      title={`Cache hit efficiency (${scope}): ${formatTokenCount(cacheReadTokens)} of ${formatTokenCount(promptTokens)} input tokens read from cache, ${formatTokenCount(missTokens)} missed`}
    >
      <span
        className="flex h-1 w-8 overflow-hidden rounded-full bg-foreground/15"
        aria-hidden="true"
      >
        <span className="h-full bg-status-ok" style={{ width: `${rawPercent}%` }} />
      </span>
      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
        Cache {label}%
      </span>
    </span>
  );
}
