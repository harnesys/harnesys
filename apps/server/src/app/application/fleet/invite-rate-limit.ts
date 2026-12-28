const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 10;
const MAX_BUCKETS = 10_000;

export const ENROLL_RATE_WINDOW_MS = 60_000;
export const ENROLL_RATE_LIMIT_PER_IP = 10;
export const ENROLL_RATE_LIMIT_PER_ORG = 20;

const buckets = new Map<string, number[]>();

export function checkInviteRateLimit(orgId: string): boolean {
  const now = Date.now();
  const prior = buckets.get(orgId) ?? [];
  const recent = prior.filter((ts) => now - ts < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) {
    buckets.set(orgId, recent);
    return false;
  }
  recent.push(now);
  buckets.set(orgId, recent);
  return true;
}

interface FixedWindowBucket {
  count: number;
  resetAt: number;
}

export class FixedWindowRateLimiter {
  private readonly store = new Map<string, FixedWindowBucket>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  take(
    key: string,
    nowMs = Date.now(),
  ): { allowed: true } | { allowed: false; retryAfterSec: number } {
    const existing = this.store.get(key);
    if (existing !== undefined && nowMs < existing.resetAt) {
      if (existing.count >= this.limit) {
        return {
          allowed: false,
          retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)),
        };
      }
      existing.count += 1;
      return { allowed: true };
    }
    if (this.store.size >= MAX_BUCKETS) {
      for (const [bucketKey, bucket] of this.store) {
        if (bucket.resetAt <= nowMs) {
          this.store.delete(bucketKey);
        }
      }
      if (this.store.size >= MAX_BUCKETS) {
        const oldest = this.store.keys().next().value;
        if (oldest !== undefined) {
          this.store.delete(oldest);
        }
      }
    }
    this.store.set(key, { count: 1, resetAt: nowMs + this.windowMs });
    return { allowed: true };
  }
}
