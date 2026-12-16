import type { NotificationRecord } from './notification.ts';

export abstract class NotificationDeliveryEnqueuerPort {
  abstract enqueue(orgId: string, notification: NotificationRecord): Promise<void>;
}
