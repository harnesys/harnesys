import type { EventsWatchAudience } from './events-watch-audience.ts';
import type { EventsWatchFrame } from './events-watch-frame.ts';

export interface EventsWatchSubscription {
  drain(): EventsWatchFrame[];
  close(): void;
}

export abstract class EventsWatchHubPort {
  abstract publish(
    orgId: string,
    topic: string,
    data: unknown,
    audience?: EventsWatchAudience,
  ): void;
  abstract subscribe(
    orgId: string,
    actorId: string | null,
    fromSeq?: number,
    onPush?: () => void,
  ): EventsWatchSubscription;
}
