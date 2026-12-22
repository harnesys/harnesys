import type {
  NotificationAppendInput,
  NotificationAppendResult,
  NotificationKind,
  NotificationListFilter,
  NotificationRecord,
  NotificationUnreadSummary,
} from './notification.ts';

export abstract class NotificationStorePort {
  abstract append(orgId: string, input: NotificationAppendInput): Promise<NotificationAppendResult>;

  abstract list(orgId: string, filter?: NotificationListFilter): Promise<NotificationRecord[]>;

  abstract listForActor(
    orgId: string,
    actorId: string,
    filter?: NotificationListFilter,
  ): Promise<NotificationRecord[]>;

  abstract markRead(orgId: string, id: string): Promise<NotificationRecord | null>;

  abstract markReadForActor(
    orgId: string,
    id: string,
    actorId: string,
  ): Promise<NotificationRecord | null>;

  abstract markDeliveredForActor(
    orgId: string,
    actorId: string,
    ids: readonly string[],
  ): Promise<number>;

  abstract markAllReadForActor(orgId: string, actorId: string): Promise<number>;

  abstract deleteForActor(orgId: string, id: string, actorId: string): Promise<boolean>;

  abstract archiveForActor(
    orgId: string,
    id: string,
    actorId: string,
    archived: boolean,
  ): Promise<NotificationRecord | null>;

  abstract unreadCount(orgId: string): Promise<number>;

  abstract unreadCountForActor(
    orgId: string,
    actorId: string,
    kind?: NotificationKind,
  ): Promise<number>;

  abstract unreadSummaryForActor(
    orgId: string,
    actorId: string,
  ): Promise<NotificationUnreadSummary>;
}
