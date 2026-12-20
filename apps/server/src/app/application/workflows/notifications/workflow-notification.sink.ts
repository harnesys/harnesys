import type {
  NotificationFanOutInput,
  NotificationFanOutResult,
} from '../../notifications/notification.service.ts';

/** Narrow notification boundary implemented by the platform NotificationService. */
export interface WorkflowNotificationSink {
  notify(input: NotificationFanOutInput): Promise<NotificationFanOutResult>;
}
