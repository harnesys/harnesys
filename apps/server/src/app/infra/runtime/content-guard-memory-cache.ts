import type { GuardVerdict } from '@harnesys/contracts';

interface CachedVerdict {
  expiresAt: number;
  verdict: GuardVerdict;
}

const verdictCache = new Map<string, CachedVerdict>();

export function readMemoryVerdict(
  digest: string,
  signals: string[],
  ttlMs: number,
): GuardVerdict | undefined {
  if (ttlMs <= 0) {
    return undefined;
  }
  const cached = verdictCache.get(digest);
  if (cached === undefined || cached.expiresAt <= Date.now()) {
    return undefined;
  }
  return { ...cached.verdict, signals };
}

export function writeMemoryVerdict(digest: string, verdict: GuardVerdict, ttlMs: number): void {
  if (ttlMs > 0) {
    verdictCache.set(digest, { expiresAt: Date.now() + ttlMs, verdict });
  }
}
