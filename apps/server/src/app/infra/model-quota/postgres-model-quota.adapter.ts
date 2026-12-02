import {
  admitQuota,
  bucketWindowStartMs,
  emptyQuotaState,
  type ModelQuotaPort,
  type ModelRateLimits,
  QUOTA_BUCKETS,
  type QuotaAdmission,
  type QuotaBucket,
  type QuotaKeyState,
} from 'harnesys';
import { sql, type Transaction } from 'kysely';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';

interface ReservationBucket {
  bucket: QuotaBucket;
  tokens: boolean;
  est: number;
}

interface ReservationRow {
  est_tokens: number;
  buckets: string;
}

export class PostgresModelQuota implements ModelQuotaPort {
  constructor(
    private readonly orgId: string,
    private readonly provider: PersistenceProvider,
  ) {}

  async admit(key: string, limits: ModelRateLimits, estTokens: number): Promise<QuotaAdmission> {
    const now = Date.now();
    const session = await this.provider.openOrg(this.orgId);
    return session.kysely.transaction().execute(async (trx) => {
      await lockKey(trx, this.orgId, key);
      const state = emptyQuotaState();
      await loadKey(trx, this.orgId, key, state);
      const reservationId = `${this.orgId}-quota-${crypto.randomUUID()}`;
      const admission = admitQuota({ state, key, limits, estTokens, reservationId }, now);
      await persistKey(trx, this.orgId, key, state);
      if (admission.granted && admission.reservation !== undefined) {
        await trx
          .insertInto('model_quota_reservations')
          .values({
            org_id: this.orgId,
            reservation_id: admission.reservation,
            model_key: key,
            est_tokens: estTokens,
            buckets: JSON.stringify(planOf(limits, estTokens)),
            created_at: new Date(now).toISOString(),
          })
          .execute();
      }
      return admission;
    });
  }

  async settle(key: string, reservation: string, actualTokens: number | undefined): Promise<void> {
    const now = Date.now();
    const session = await this.provider.openOrg(this.orgId);
    await session.kysely.transaction().execute(async (trx) => {
      await lockKey(trx, this.orgId, key);
      const reservationRow = await trx
        .selectFrom('model_quota_reservations')
        .select(['est_tokens', 'buckets'])
        .where('org_id', '=', this.orgId)
        .where('reservation_id', '=', reservation)
        .where('model_key', '=', key)
        .executeTakeFirst();
      if (!reservationRow) {
        return;
      }
      const buckets = parseReservationBuckets(reservationRow);
      for (const entry of buckets) {
        await settleBucket(trx, this.orgId, key, entry, actualTokens, now);
      }
      await trx
        .deleteFrom('model_quota_reservations')
        .where('org_id', '=', this.orgId)
        .where('reservation_id', '=', reservation)
        .execute();
    });
  }
}

async function lockKey(trx: Transaction<OrgDB>, orgId: string, key: string): Promise<void> {
  await sql`SELECT pg_advisory_xact_lock(hashtext(${`${orgId}:${key}`}))`.execute(trx);
}

async function loadKey(
  trx: Transaction<OrgDB>,
  orgId: string,
  key: string,
  state: ReturnType<typeof emptyQuotaState>,
): Promise<void> {
  const rows = await trx
    .selectFrom('model_quota_windows')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('model_key', '=', key)
    .execute();
  const keyState: QuotaKeyState = { buckets: new Map(), reservations: new Map() };
  for (const row of rows) {
    keyState.buckets.set(row.bucket as QuotaBucket, {
      windowStartMs: Number(row.window_start),
      requests: Number(row.requests),
      tokens: Number(row.tokens),
      reservedRequests: Number(row.reserved_requests),
      reservedTokens: Number(row.reserved_tokens),
    });
  }
  state.keys.set(key, keyState);
}

async function persistKey(
  trx: Transaction<OrgDB>,
  orgId: string,
  key: string,
  state: ReturnType<typeof emptyQuotaState>,
): Promise<void> {
  const keyState = state.keys.get(key);
  if (!keyState) {
    return;
  }
  for (const [bucket, bucketState] of keyState.buckets) {
    const values = {
      org_id: orgId,
      model_key: key,
      bucket,
      window_start: bucketState.windowStartMs,
      requests: bucketState.requests,
      tokens: bucketState.tokens,
      reserved_requests: bucketState.reservedRequests,
      reserved_tokens: bucketState.reservedTokens,
    };
    await trx
      .insertInto('model_quota_windows')
      .values(values)
      .onConflict((conflict) =>
        conflict.columns(['org_id', 'model_key', 'bucket']).doUpdateSet({
          window_start: values.window_start,
          requests: values.requests,
          tokens: values.tokens,
          reserved_requests: values.reserved_requests,
          reserved_tokens: values.reserved_tokens,
        }),
      )
      .execute();
  }
}

function planOf(limits: ModelRateLimits, estTokens: number): ReservationBucket[] {
  const est = Math.max(0, Math.round(estTokens));
  const plan: ReservationBucket[] = [];
  for (const bucket of QUOTA_BUCKETS) {
    if ((limits[bucket] ?? 0) <= 0) {
      continue;
    }
    const tokens = bucket === 'tpm' || bucket === 'tpd';
    plan.push({ bucket, tokens, est: tokens ? est : 1 });
  }
  return plan;
}

function parseReservationBuckets(row: ReservationRow): ReservationBucket[] {
  try {
    const parsed = JSON.parse(row.buckets) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (entry): entry is ReservationBucket =>
        entry !== null &&
        typeof entry === 'object' &&
        typeof (entry as ReservationBucket).bucket === 'string' &&
        typeof (entry as ReservationBucket).tokens === 'boolean' &&
        typeof (entry as ReservationBucket).est === 'number',
    );
  } catch {
    return [];
  }
}

async function settleBucket(
  trx: Transaction<OrgDB>,
  orgId: string,
  key: string,
  entry: ReservationBucket,
  actualTokens: number | undefined,
  now: number,
): Promise<void> {
  const row = await trx
    .selectFrom('model_quota_windows')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('model_key', '=', key)
    .where('bucket', '=', entry.bucket)
    .executeTakeFirst();
  if (!row) {
    return;
  }
  const sameWindow = Number(row.window_start) === bucketWindowStartMs(entry.bucket, now);
  const actual = actualTokens === undefined ? undefined : Math.max(0, Math.round(actualTokens));
  const requests =
    sameWindow && actual !== undefined ? Number(row.requests) + 1 : Number(row.requests);
  const tokens =
    sameWindow && actual !== undefined ? Number(row.tokens) + actual : Number(row.tokens);
  const reservedRequests = entry.tokens
    ? Number(row.reserved_requests)
    : Math.max(0, Number(row.reserved_requests) - 1);
  const reservedTokens = entry.tokens
    ? Math.max(0, Number(row.reserved_tokens) - entry.est)
    : Number(row.reserved_tokens);
  await trx
    .updateTable('model_quota_windows')
    .set({
      requests,
      tokens,
      reserved_requests: reservedRequests,
      reserved_tokens: reservedTokens,
    })
    .where('org_id', '=', orgId)
    .where('model_key', '=', key)
    .where('bucket', '=', entry.bucket)
    .execute();
}
