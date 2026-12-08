import { type EventsWatchPresenceFrame, PRESENCE_WATCH_TOPIC } from '@harnesys/studio-shared';
import { eventsWatchUrl } from './events';
import { watchEventSource } from './sse';

export function watchPresence(
  orgId: string,
  onFrame: (frame: EventsWatchPresenceFrame) => void,
  options?: { onOpen?: () => void; onError?: () => void },
): () => void {
  return watchEventSource(
    eventsWatchUrl,
    PRESENCE_WATCH_TOPIC,
    (data) => {
      try {
        const frame = JSON.parse(data) as EventsWatchPresenceFrame;
        if (frame.orgId === orgId) {
          onFrame(frame);
        }
      } catch {
        // ignore malformed frames
      }
    },
    { orgId, ...options },
  );
}
