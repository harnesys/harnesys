import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@harnesys/brix';
import { type Selectable, sql } from 'kysely';
import type {
  NotificationDeliveryJob,
  NotificationDeliveryQueueEntry,
  NotificationDeliveryRescheduleInput,
  NotificationDeliverySnapshot,
} from '../../domain/notifications/notification-delivery.ts';
import { NotificationDeliveryQueuePort } from '../../domain/notifications/notification-delivery-queue.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { lockRowSkipLocked } from '../persistence/org-sql.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { NotificationDeliveryQueueTable } from '../persistence/schema/org-db.usage.ts';

export const NOTIFICATION_DELIVERY_LEASE_MS = 120_000;
export const NOTIFICATION_DELIVERY_CLAIM_MAX_LIMIT = 200;
const ENQUEUE_CHUNK_SIZE = 25;
const CLAIM_COLUMNS = [
  'id',
  'notification_id',
  'delivery_key',
  'actor_id',
  'channel',
  'snapshot_json',
  'attempts',
  'next_attempt_at',
  'locked_until',
  'claim_token',
  'last_error',
  'created_at',
] as const;

type QueueRow = Selectable<NotificationDeliveryQueueTable>;

@Injectable()
export class NotificationDeliveryQueueStore extends NotificationDeliveryQueuePort {
  private readonly log: Logger;

  constructor(
    private readonly provider: PersistenceProvider,
    @Inject(Logger) logger: Logger,
  ) {
    super();
    this.log = logger.child('notification-delivery-queue');
  }

  override async enqueue(
    orgId: string,
    entries: readonly NotificationDeliveryQueueEntry[],
  ): Promise<void> {
    if (entries.length === 0) {
      return;
    }
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const createdAt = new Date().toISOString();
        const values = entries.map((entry) => ({
          org_id: orgId,
          id: randomUUID(),
          notification_id: entry.notificationId,
          delivery_key: entry.deliveryKey,
          actor_id: entry.actorId,
          channel: entry.channel,
          snapshot_json: JSON.stringify(entry.snapshot),
          attempts: 0,
          next_attempt_at: entry.nextAttemptAt,
          locked_until: null,
          claim_token: null,
          last_error: null,
          created_at: createdAt,
        }));
        const executor = writeExecutorFor(orgId);
        for (let index = 0; index < values.length; index += ENQUEUE_CHUNK_SIZE) {
          await executor
            .insertInto('notification_delivery_queue')
            .values(values.slice(index, index + ENQUEUE_CHUNK_SIZE))
            .onConflict((conflict) =>
              conflict.columns(['org_id', 'delivery_key', 'actor_id', 'channel']).doNothing(),
            )
            .execute();
        }
      },
      'notification delivery enqueue',
    );
  }

  override async claimDue(
    orgId: string,
    now: string,
    limit: number,
  ): Promise<NotificationDeliveryJob[]> {
    const nowMs = Date.parse(now);
    if (Number.isNaN(nowMs)) {
      throw new Error(`invalid claim time: ${now}`);
    }
    const boundedLimit = boundLimit(limit);
    const lockedUntil = new Date(nowMs + NOTIFICATION_DELIVERY_LEASE_MS).toISOString();
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const base = executor
          .selectFrom('notification_delivery_queue')
          .select(CLAIM_COLUMNS)
          .where('org_id', '=', orgId)
          .where('next_attempt_at', '<=', now)
          .where((eb) => eb.or([eb('locked_until', 'is', null), eb('locked_until', '<=', now)]))
          .orderBy('next_attempt_at')
          .orderBy('created_at')
          .orderBy('id')
          .limit(boundedLimit);
        const rows = await lockRowSkipLocked(base, session).execute();
        const claimed: NotificationDeliveryJob[] = [];
        for (const row of rows) {
          const claimToken = randomUUID();
          const updated = await executor
            .updateTable('notification_delivery_queue')
            .set({
              attempts: sql<number>`attempts + 1`,
              locked_until: lockedUntil,
              claim_token: claimToken,
            })
            .where('org_id', '=', orgId)
            .where('id', '=', row.id)
            .where('next_attempt_at', '<=', now)
            .where((eb) => eb.or([eb('locked_until', 'is', null), eb('locked_until', '<=', now)]))
            .returningAll()
            .executeTakeFirst();
          if (updated === undefined) {
            continue;
          }
          claimed.push(toJob(updated, claimToken));
        }
        return claimed;
      },
      'notification delivery claim',
    );
  }

  override async complete(orgId: string, id: string, claimToken: string): Promise<boolean> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const deleted = await writeExecutorFor(orgId)
          .deleteFrom('notification_delivery_queue')
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .where('claim_token', '=', claimToken)
          .returning('id')
          .execute();
        return deleted.length > 0;
      },
      'notification delivery complete',
    );
  }

  override async renewLease(
    orgId: string,
    id: string,
    claimToken: string,
    leaseUntilMs?: number,
  ): Promise<boolean> {
    const lockedUntil = new Date(
      leaseUntilMs ?? Date.now() + NOTIFICATION_DELIVERY_LEASE_MS,
    ).toISOString();
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const row = await writeExecutorFor(orgId)
          .updateTable('notification_delivery_queue')
          .set({ locked_until: lockedUntil })
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .where('claim_token', '=', claimToken)
          .returning('id')
          .executeTakeFirst();
        return row !== undefined;
      },
      'notification delivery lease renewal',
    );
  }

  override async reschedule(
    orgId: string,
    id: string,
    claimToken: string,
    input: NotificationDeliveryRescheduleInput,
  ): Promise<boolean> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const row = await writeExecutorFor(orgId)
          .updateTable('notification_delivery_queue')
          .set({
            next_attempt_at: input.nextAttemptAt,
            last_error: input.lastError,
            locked_until: null,
            claim_token: null,
          })
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .where('claim_token', '=', claimToken)
          .returning('id')
          .executeTakeFirst();
        return row !== undefined;
      },
      'notification delivery reschedule',
    );
  }

  override async drop(
    orgId: string,
    id: string,
    claimToken: string,
    reason: string,
  ): Promise<boolean> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const deleted = await writeExecutorFor(orgId)
          .deleteFrom('notification_delivery_queue')
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .where('claim_token', '=', claimToken)
          .returning('id')
          .execute();
        if (deleted.length > 0) {
          this.log.debug({ orgId, id, reason }, 'notification delivery job dropped');
          return true;
        }
        return false;
      },
      'notification delivery drop',
    );
  }

  override async deleteByActor(orgId: string, actorId: string): Promise<number> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const deleted = await writeExecutorFor(orgId)
          .deleteFrom('notification_delivery_queue')
          .where('org_id', '=', orgId)
          .where('actor_id', '=', actorId)
          .returning('id')
          .execute();
        return deleted.length;
      },
      'notification delivery delete by actor',
    );
  }
}

function boundLimit(limit: number): number {
  if (!Number.isFinite(limit)) {
    return 1;
  }
  return Math.min(Math.max(Math.trunc(limit), 1), NOTIFICATION_DELIVERY_CLAIM_MAX_LIMIT);
}

function toJob(row: QueueRow, claimToken: string): NotificationDeliveryJob {
  return {
    orgId: row.org_id,
    id: row.id,
    notificationId: row.notification_id,
    deliveryKey: row.delivery_key,
    actorId: row.actor_id,
    channel: row.channel,
    snapshot: JSON.parse(row.snapshot_json) as NotificationDeliverySnapshot,
    attempts: Number(row.attempts),
    nextAttemptAt: row.next_attempt_at,
    lockedUntil: row.locked_until ?? '',
    claimToken: row.claim_token ?? claimToken,
    lastError: row.last_error,
    createdAt: row.created_at,
  };
}
