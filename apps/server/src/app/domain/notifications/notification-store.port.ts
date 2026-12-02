import type {
  NotificationAppendInput,
  NotificationListFilter,
  NotificationRecord,
} from './notification.ts';

export abstract class NotificationStorePort {
  abstract append(orgId: string, input: NotificationAppendInput): Promise<NotificationRecord>;

  abstract list(orgId: string, filter?: NotificationListFilter): Promise<NotificationRecord[]>;

  abstract markRead(orgId: string, id: string): Promise<NotificationRecord | null>;

  abstract unreadCount(orgId: string): Promise<number>;
}
