import type { NotificationRecord } from './notification.ts';

export interface NotificationEvent {
  type: 'created';
  notification: NotificationRecord;
}

export type NotificationEventListener = (orgId: string, event: NotificationEvent) => void;

export abstract class NotificationEventsPort {
  abstract subscribe(listener: NotificationEventListener): () => void;

  abstract emit(orgId: string, event: NotificationEvent): void;
}
