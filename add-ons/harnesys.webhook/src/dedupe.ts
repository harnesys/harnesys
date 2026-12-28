import type { AddonContext } from '@harnesys/sdk';
import { sha256Hex } from './auth.ts';
import type { HookConfig } from './config.ts';
import {
  dedupClaim,
  dedupCleanup,
  dedupDeleteClaim,
  dedupGet,
  dedupPut,
  dedupUpdateOutcome,
} from './store.ts';
import { canonicalQuery } from './text.ts';

export const DAY_MS = 24 * 60 * 60 * 1000;
const PENDING_OUTCOME = 'pending';

export interface DedupKeys {
  idemKey: string;
  hashKey: string;
  thrKey: string;
}

export interface DedupSource {
  method: string;
  headers: Record<string, string>;
  query: Record<string, string>;
  body: unknown;
  rawBody: string;
}

export type DedupRejection = { kind: 'replay'; outcome: string } | { kind: 'throttled' } | null;

function basisOf(source: DedupSource): string {
  if (source.method === 'GET') {
    return canonicalQuery(source.query);
  }
  if (source.rawBody) {
    return source.rawBody;
  }
  return typeof source.body === 'string' ? source.body : '';
}

async function dedupKeys(
  config: HookConfig,
  instanceId: string,
  source: DedupSource,
): Promise<DedupKeys> {
  const idem = config.honorIdempotencyKey ? (source.headers['idempotency-key'] ?? '') : '';
  return {
    idemKey: idem ? `idem:${instanceId}:${idem}` : '',
    hashKey:
      config.dedupeWindowSec > 0 ? `hash:${instanceId}:${await sha256Hex(basisOf(source))}` : '',
    thrKey: config.throttleSec > 0 ? `thr:${instanceId}` : '',
  };
}

async function releaseClaimed(
  ctx: AddonContext,
  claimed: readonly string[],
  createdMs: number,
): Promise<void> {
  for (const key of claimed) {
    await dedupDeleteClaim(ctx, key, createdMs);
  }
}

/**
 * Atomically claims all configured dedupe/throttle keys BEFORE firing the
 * trigger, so concurrent identical retries cannot both pass and fire duplicates.
 */
export async function claimDedupe(
  ctx: AddonContext,
  config: HookConfig,
  instanceId: string,
  source: DedupSource,
): Promise<{ keys: DedupKeys; rejection: DedupRejection }> {
  const nowMs = Date.now();
  await dedupCleanup(ctx, nowMs - DAY_MS);
  const keys = await dedupKeys(config, instanceId, source);
  const claimed: string[] = [];

  if (keys.idemKey) {
    const won = await dedupClaim(ctx, {
      key: keys.idemKey,
      instanceId,
      outcome: PENDING_OUTCOME,
      nowMs,
      windowMs: DAY_MS,
    });
    if (!won) {
      const hit = await dedupGet(ctx, keys.idemKey);
      return { keys, rejection: { kind: 'replay', outcome: hit?.outcome ?? PENDING_OUTCOME } };
    }
    claimed.push(keys.idemKey);
  }

  if (keys.hashKey) {
    const won = await dedupClaim(ctx, {
      key: keys.hashKey,
      instanceId,
      outcome: PENDING_OUTCOME,
      nowMs,
      windowMs: config.dedupeWindowSec * 1000,
    });
    if (!won) {
      await releaseClaimed(ctx, claimed, nowMs);
      const hit = await dedupGet(ctx, keys.hashKey);
      return { keys, rejection: { kind: 'replay', outcome: hit?.outcome ?? PENDING_OUTCOME } };
    }
    claimed.push(keys.hashKey);
  }

  if (keys.thrKey) {
    const won = await dedupClaim(ctx, {
      key: keys.thrKey,
      instanceId,
      outcome: PENDING_OUTCOME,
      nowMs,
      windowMs: config.throttleSec * 1000,
    });
    if (!won) {
      await releaseClaimed(ctx, claimed, nowMs);
      return { keys, rejection: { kind: 'throttled' } };
    }
    claimed.push(keys.thrKey);
  }

  return { keys, rejection: null };
}

export async function finalizeDedupe(
  ctx: AddonContext,
  keys: DedupKeys,
  statusText: string,
): Promise<void> {
  if (keys.idemKey) {
    await dedupUpdateOutcome(ctx, keys.idemKey, statusText);
  }
  if (keys.hashKey) {
    await dedupUpdateOutcome(ctx, keys.hashKey, statusText);
  }
  if (keys.thrKey) {
    await dedupUpdateOutcome(ctx, keys.thrKey, statusText);
  }
}

export async function writeDedupe(
  ctx: AddonContext,
  keys: DedupKeys,
  instanceId: string,
  statusText: string,
): Promise<void> {
  if (keys.idemKey) {
    await dedupPut(ctx, keys.idemKey, instanceId, statusText);
  }
  if (keys.hashKey) {
    await dedupPut(ctx, keys.hashKey, instanceId, statusText);
  }
  if (keys.thrKey) {
    await dedupPut(ctx, keys.thrKey, instanceId, statusText);
  }
}
