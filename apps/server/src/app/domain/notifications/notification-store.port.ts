import type {
  NotificationAppendInput,
  NotificationListFilter,
  NotificationRecord,
} from './notification.ts';

export abstract class NotificationStorePort {
  abstract append(orgId: string, input: NotificationAppendInput): NotificationRecord;

  abstract list(orgId: string, filter?: NotificationListFilter): NotificationRecord[];

  abstract markRead(orgId: string, id: string): NotificationRecord | null;

  abstract unreadCount(orgId: string): number;
}
