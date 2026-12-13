import {
  decideModelConcurrency,
  MODEL_CONCURRENCY_LEASE_TTL_MS,
  type ModelConcurrencyAdmission,
  type ModelConcurrencyCounters,
  type ModelConcurrencyPort,
  type ModelConcurrencySnapshot,
} from 'harnesys';
import { sql, type Transaction } from 'kysely';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { MODEL_CONCURRENCY_OWNER_ID } from './model-concurrency-owner.ts';

type LeaseColumn = 'provider_key' | 'model_key';

export class PostgresModelConcurrency implements ModelConcurrencyPort {
  constructor(
    private readonly orgId: string,
    private readonly provider: PersistenceProvider,
  ) {}

  async acquire(counters: ModelConcurrencyCounters): Promise<ModelConcurrencyAdmission> {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const session = await this.provider.openOrg(this.orgId);
    return session.kysely.transaction().execute(async (trx) => {
      await lockKeys(trx, this.orgId, counters);
      await pruneExpired(trx, this.orgId, nowIso);
      const providerUsage = await countLeases(
        trx,
        this.orgId,
        'provider_key',
        counters.providerKey,
        nowIso,
      );
      const modelUsage = await countLeases(trx, this.orgId, 'model_key', counters.modelKey, nowIso);
      const leaseId = `${this.orgId}-concurrency-${crypto.randomUUID()}`;
      const admission = decideModelConcurrency({
        counters,
        usage: { provider: providerUsage, model: modelUsage },
        leaseId,
      });
      if (admission.kind === 'granted') {
        await trx
          .insertInto('model_concurrency_leases')
          .values({
            org_id: this.orgId,
            owner_id: MODEL_CONCURRENCY_OWNER_ID,
            lease_id: leaseId,
            provider_key: counters.providerKey,
            model_key: counters.modelKey,
            expires_at: new Date(nowMs + MODEL_CONCURRENCY_LEASE_TTL_MS).toISOString(),
          })
          .execute();
      }
      return admission;
    });
  }

  async release(leaseId: string): Promise<void> {
    const session = await this.provider.openOrg(this.orgId);
    await session.kysely.transaction().execute(async (trx) => {
      await trx
        .deleteFrom('model_concurrency_leases')
        .where('org_id', '=', this.orgId)
        .where('lease_id', '=', leaseId)
        .execute();
    });
  }

  async snapshot(): Promise<ModelConcurrencySnapshot> {
    const nowIso = new Date().toISOString();
    const session = await this.provider.openOrg(this.orgId);
    return session.kysely.transaction().execute(async (trx) => {
      await pruneExpired(trx, this.orgId, nowIso);
      return {
        provider: await leasesByKey(trx, this.orgId, 'provider_key', nowIso),
        model: await leasesByKey(trx, this.orgId, 'model_key', nowIso),
      };
    });
  }

  dispose(): void {}
}

async function lockKeys(
  trx: Transaction<OrgDB>,
  orgId: string,
  counters: ModelConcurrencyCounters,
): Promise<void> {
  const keys = [...new Set([counters.providerKey, counters.modelKey])].sort();
  for (const key of keys) {
    await sql`SELECT pg_advisory_xact_lock(hashtext(${`${orgId}:concurrency:${key}`}))`.execute(
      trx,
    );
  }
}

async function pruneExpired(trx: Transaction<OrgDB>, orgId: string, nowIso: string): Promise<void> {
  await trx
    .deleteFrom('model_concurrency_leases')
    .where('org_id', '=', orgId)
    .where('expires_at', '<=', nowIso)
    .execute();
}

async function countLeases(
  trx: Transaction<OrgDB>,
  orgId: string,
  column: LeaseColumn,
  value: string,
  nowIso: string,
): Promise<number> {
  const row = await trx
    .selectFrom('model_concurrency_leases')
    .select((eb) => eb.fn.countAll<string>().as('count'))
    .where('org_id', '=', orgId)
    .where(column, '=', value)
    .where('expires_at', '>', nowIso)
    .executeTakeFirst();
  return Number(row?.count ?? 0);
}

async function leasesByKey(
  trx: Transaction<OrgDB>,
  orgId: string,
  column: LeaseColumn,
  nowIso: string,
): Promise<Map<string, number>> {
  const rows = await trx
    .selectFrom('model_concurrency_leases')
    .select([column, (eb) => eb.fn.countAll<string>().as('count')])
    .where('org_id', '=', orgId)
    .where('expires_at', '>', nowIso)
    .groupBy(column)
    .execute();
  return new Map(rows.map((row) => [row[column], Number(row.count)]));
}
