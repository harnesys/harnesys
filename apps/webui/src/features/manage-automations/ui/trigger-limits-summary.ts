import type { AddonTriggerLimits } from '@/features/manage-addons/lib/view-sections';

export function triggerLimitsSummary(limits: AddonTriggerLimits): string[] {
  const parts: string[] = [];
  if (limits.perDay !== undefined) {
    parts.push(`at most ${limits.perDay} ${limits.perDay === 1 ? 'fire' : 'fires'} per 24 hours`);
  }
  if (limits.throttleSec !== undefined && limits.throttleSec > 0) {
    parts.push(`minimum ${limits.throttleSec}s between fires`);
  }
  if (limits.maxBurst !== undefined) {
    parts.push(`at most ${limits.maxBurst} ${limits.maxBurst === 1 ? 'fire' : 'fires'} per second`);
  }
  return parts;
}
