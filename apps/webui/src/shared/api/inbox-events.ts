import type { EventsWatchNotificationFrame } from '@harnesys/studio-shared';
import { eventsWatchUrl, watchEventSource } from './events';

export function watchNotificationsEvents(
  orgId: string,
  onFrame?: (frame: EventsWatchNotificationFrame) => void,
): () => void {
  return watchEventSource(
    eventsWatchUrl,
    'notifications',
    (data) => {
      try {
        const frame = JSON.parse(data) as EventsWatchNotificationFrame;
        if (frame.orgId === orgId) {
          onFrame?.(frame);
        }
      } catch {
        // ignore malformed frames
      }
    },
    { orgId },
  );
}
