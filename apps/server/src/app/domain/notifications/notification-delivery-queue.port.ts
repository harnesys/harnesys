import type {
  NotificationDeliveryJob,
  NotificationDeliveryQueueEntry,
  NotificationDeliveryRescheduleInput,
} from './notification-delivery.ts';

export abstract class NotificationDeliveryQueuePort {
  abstract enqueue(
    orgId: string,
    entries: readonly NotificationDeliveryQueueEntry[],
  ): Promise<void>;

  abstract claimDue(orgId: string, now: string, limit: number): Promise<NotificationDeliveryJob[]>;

  abstract complete(orgId: string, id: string, claimToken: string): Promise<boolean>;

  abstract renewLease(
    orgId: string,
    id: string,
    claimToken: string,
    leaseUntilMs?: number,
  ): Promise<boolean>;

  abstract reschedule(
    orgId: string,
    id: string,
    claimToken: string,
    input: NotificationDeliveryRescheduleInput,
  ): Promise<boolean>;

  abstract drop(orgId: string, id: string, claimToken: string, reason: string): Promise<boolean>;

  abstract deleteByActor(orgId: string, actorId: string): Promise<number>;
}
