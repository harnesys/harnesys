import { randomUUID } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import type { Selectable } from 'kysely';
import type {
  PushSubscriptionRecord,
  PushSubscriptionRotateInput,
  PushSubscriptionUpsertInput,
} from '../../domain/notifications/push-subscription.ts';
import { PushSubscriptionStorePort } from '../../domain/notifications/push-subscription-store.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { PushSubscriptionsTable } from '../persistence/schema/org-db.usage.ts';

type SubscriptionRow = Selectable<PushSubscriptionsTable>;

@Injectable()
export class PushSubscriptionStore extends PushSubscriptionStorePort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  override async upsert(
    orgId: string,
    actorId: string,
    input: PushSubscriptionUpsertInput,
  ): Promise<PushSubscriptionRecord> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const now = new Date().toISOString();
        const row = await writeExecutorFor(orgId)
          .insertInto('push_subscriptions')
          .values({
            org_id: orgId,
            id: randomUUID(),
            actor_id: actorId,
            endpoint: input.endpoint,
            p256dh: input.p256dh,
            auth: input.auth,
            expiration_time: input.expirationTime,
            device_label: input.deviceLabel,
            rotate_token_hash: input.rotateTokenHash,
            created_at: now,
            updated_at: now,
          })
          .onConflict((conflict) =>
            conflict.columns(['org_id', 'endpoint']).doUpdateSet((eb) => ({
              actor_id: eb.ref('excluded.actor_id'),
              p256dh: eb.ref('excluded.p256dh'),
              auth: eb.ref('excluded.auth'),
              expiration_time: eb.ref('excluded.expiration_time'),
              device_label: eb.ref('excluded.device_label'),
              rotate_token_hash: eb.ref('excluded.rotate_token_hash'),
              updated_at: eb.ref('excluded.updated_at'),
            })),
          )
          .returningAll()
          .executeTakeFirst();
        if (row === undefined) {
          throw new Error(`push subscription for ${orgId} upsert failed`);
        }
        return toRecord(row);
      },
      'push subscription upsert',
    );
  }

  override async listForActor(orgId: string, actorId: string): Promise<PushSubscriptionRecord[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await kyselyExecutorFor(orgId, session)
      .selectFrom('push_subscriptions')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('actor_id', '=', actorId)
      .orderBy('created_at')
      .orderBy('id')
      .execute();
    return rows.map(toRecord);
  }

  override async deleteByEndpoint(
    orgId: string,
    actorId: string,
    endpoint: string,
  ): Promise<boolean> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const deleted = await writeExecutorFor(orgId)
          .deleteFrom('push_subscriptions')
          .where('org_id', '=', orgId)
          .where('actor_id', '=', actorId)
          .where('endpoint', '=', endpoint)
          .returning('id')
          .execute();
        return deleted.length > 0;
      },
      'push subscription delete by endpoint',
    );
  }

  override async deleteByIds(orgId: string, ids: readonly string[]): Promise<number> {
    if (ids.length === 0) {
      return 0;
    }
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const deleted = await writeExecutorFor(orgId)
          .deleteFrom('push_subscriptions')
          .where('org_id', '=', orgId)
          .where('id', 'in', [...ids])
          .returning('id')
          .execute();
        return deleted.length;
      },
      'push subscription delete by ids',
    );
  }

  override async deleteByActor(orgId: string, actorId: string): Promise<number> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const deleted = await writeExecutorFor(orgId)
          .deleteFrom('push_subscriptions')
          .where('org_id', '=', orgId)
          .where('actor_id', '=', actorId)
          .returning('id')
          .execute();
        return deleted.length;
      },
      'push subscription delete by actor',
    );
  }

  override async rotateByTokenHash(
    orgId: string,
    oldHash: string,
    input: PushSubscriptionRotateInput,
  ): Promise<PushSubscriptionRecord | null> {
    try {
      return await orgTransactions().runInTransaction(
        orgId,
        async () => {
          await this.provider.openOrg(orgId);
          const row = await writeExecutorFor(orgId)
            .updateTable('push_subscriptions')
            .set({
              endpoint: input.endpoint,
              p256dh: input.p256dh,
              auth: input.auth,
              expiration_time: input.expirationTime,
              rotate_token_hash: input.rotateTokenHash,
              updated_at: new Date().toISOString(),
            })
            .where('org_id', '=', orgId)
            .where('rotate_token_hash', '=', oldHash)
            .returningAll()
            .executeTakeFirst();
          return row === undefined ? null : toRecord(row);
        },
        'push subscription rotate',
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        return null;
      }
      throw error;
    }
  }
}

function toRecord(row: SubscriptionRow): PushSubscriptionRecord {
  return {
    orgId: row.org_id,
    id: row.id,
    actorId: row.actor_id,
    endpoint: row.endpoint,
    p256dh: row.p256dh,
    auth: row.auth,
    expirationTime: row.expiration_time === null ? null : Number(row.expiration_time),
    deviceLabel: row.device_label,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    rotateTokenHash: row.rotate_token_hash,
  };
}
