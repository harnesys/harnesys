import { bucketWindowStartMs, QUOTA_BUCKETS, type QuotaBucket } from 'harnesys';
import type { Transaction } from 'kysely';
import type { OrgDB } from '../persistence/schema/org-db.ts';

// Provider streams can stay open for hours. Expiring a live reservation removes its
// row before settle and silently drops actual usage, so the TTL is a safe upper bound.
export const QUOTA_RESERVATION_TTL_MS = 6 * 60 * 60_000;

export interface ReservationBucket {
  bucket: QuotaBucket;
  windowStartMs: number;
  tokens: boolean;
  est: number;
}

export interface ReservationRow {
  est_tokens: number;
  buckets: string;
  created_at: string;
}

interface StaleReservationRow extends ReservationRow {
  reservation_id: string;
}

type QuotaTransaction = Transaction<OrgDB>;

export function parseReservationBuckets(row: ReservationRow): ReservationBucket[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(row.buckets) as unknown;
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) {
    return [];
  }
  const createdAtMs = Date.parse(row.created_at);
  const fallbackMs = Number.isFinite(createdAtMs) ? createdAtMs : 0;
  return parsed.flatMap((entry) => {
    if (!isReservationBucket(entry)) {
      return [];
    }
    return [
      {
        ...entry,
        windowStartMs:
          typeof entry.windowStartMs === 'number'
            ? entry.windowStartMs
            : bucketWindowStartMs(entry.bucket, fallbackMs),
      },
    ];
  });
}

export async function reconcileReservations(
  trx: QuotaTransaction,
  orgId: string,
  key: string,
  now: number,
): Promise<void> {
  const cutoff = new Date(now - QUOTA_RESERVATION_TTL_MS).toISOString();
  const stale = await trx
    .selectFrom('model_quota_reservations')
    .select(['reservation_id', 'est_tokens', 'buckets', 'created_at'])
    .where('org_id', '=', orgId)
    .where('model_key', '=', key)
    .where('created_at', '<', cutoff)
    .execute();
  const staleIds = stale
    .filter((row) => isStaleReservation(row, now))
    .map((row) => row.reservation_id);
  if (staleIds.length > 0) {
    await trx
      .deleteFrom('model_quota_reservations')
      .where('org_id', '=', orgId)
      .where('reservation_id', 'in', staleIds)
      .execute();
  }
  const reservations = await trx
    .selectFrom('model_quota_reservations')
    .select(['est_tokens', 'buckets', 'created_at'])
    .where('org_id', '=', orgId)
    .where('model_key', '=', key)
    .execute();
  const windows = await trx
    .selectFrom('model_quota_windows')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('model_key', '=', key)
    .execute();
  const reserved = reservedByBucket(windows, reservations);
  for (const window of windows) {
    const bucket = window.bucket as QuotaBucket;
    const current = reserved.get(bucket) ?? { requests: 0, tokens: 0 };
    if (
      Number(window.reserved_requests) === current.requests &&
      Number(window.reserved_tokens) === current.tokens
    ) {
      continue;
    }
    await trx
      .updateTable('model_quota_windows')
      .set({ reserved_requests: current.requests, reserved_tokens: current.tokens })
      .where('org_id', '=', orgId)
      .where('model_key', '=', key)
      .where('bucket', '=', window.bucket)
      .execute();
  }
}

function isStaleReservation(row: StaleReservationRow, now: number): boolean {
  return !parseReservationBuckets(row).some(
    (entry) => entry.windowStartMs === bucketWindowStartMs(entry.bucket, now),
  );
}

function reservedByBucket(
  windows: readonly { bucket: string; window_start: number }[],
  reservations: ReservationRow[],
): Map<QuotaBucket, { requests: number; tokens: number }> {
  const reserved = new Map<QuotaBucket, { requests: number; tokens: number }>();
  for (const reservation of reservations) {
    for (const entry of parseReservationBuckets(reservation)) {
      const window = windows.find((row) => row.bucket === entry.bucket);
      if (!window || Number(window.window_start) !== entry.windowStartMs) {
        continue;
      }
      addReserved(reserved, entry);
    }
  }
  return reserved;
}

function addReserved(
  reserved: Map<QuotaBucket, { requests: number; tokens: number }>,
  entry: ReservationBucket,
): void {
  const current = reserved.get(entry.bucket) ?? { requests: 0, tokens: 0 };
  if (entry.tokens) {
    current.tokens += entry.est;
  } else {
    current.requests += 1;
  }
  reserved.set(entry.bucket, current);
}

function isReservationBucket(
  value: unknown,
): value is Omit<ReservationBucket, 'windowStartMs'> & { windowStartMs?: number } {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const entry = value as Record<string, unknown>;
  return (
    isQuotaBucket(entry.bucket) &&
    typeof entry.tokens === 'boolean' &&
    typeof entry.est === 'number' &&
    (entry.windowStartMs === undefined || typeof entry.windowStartMs === 'number')
  );
}

function isQuotaBucket(value: unknown): value is QuotaBucket {
  return QUOTA_BUCKETS.some((bucket) => bucket === value);
}
