import type { EventsWatchNotificationFrame } from '@harnesys/studio-shared';
import { ORG_AUDIENCE } from '../../domain/events-watch/events-watch-audience.ts';
import type { EventsWatchHubPort } from '../../domain/events-watch/events-watch-hub.port.ts';
import type { NotificationEvent } from '../../domain/notifications/notification-events.port.ts';

export function publishNotificationFrame(
  hub: EventsWatchHubPort,
  orgId: string,
  event: NotificationEvent,
): void {
  const frame: EventsWatchNotificationFrame = {
    orgId,
    type: 'created',
    notification: event.notification,
  };
  const recipientActorId = event.notification.recipientActorId;
  hub.publish(
    orgId,
    'notifications',
    frame,
    recipientActorId === null ? ORG_AUDIENCE : { kind: 'actors', actorIds: [recipientActorId] },
  );
}
