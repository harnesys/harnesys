import { Inject, Injectable, Logger } from '@harnesys/brix';
import type {
  NotificationEvent,
  NotificationEventListener,
} from '../../domain/notifications/notification-events.port.ts';
import { NotificationEventsPort } from '../../domain/notifications/notification-events.port.ts';

@Injectable()
export class NotificationEventsAdapter extends NotificationEventsPort {
  private readonly listeners = new Set<NotificationEventListener>();
  private readonly logger: Logger;

  constructor(@Inject(Logger) logger: Logger) {
    super();
    this.logger = logger.child('notifications-events');
  }

  override subscribe(listener: NotificationEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  override emit(orgId: string, event: NotificationEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(orgId, event);
      } catch (error) {
        this.logger.warn({ orgId, error: String(error) }, 'notification listener failed');
      }
    }
  }
}
