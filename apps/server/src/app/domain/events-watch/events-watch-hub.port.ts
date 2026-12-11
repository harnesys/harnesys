import type { EventsWatchResyncReason } from '@harnesys/studio-shared';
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
  /** Tells every subscriber its state is no longer authoritative and must be refetched. */
  abstract resync(orgId: string, reason: EventsWatchResyncReason): void;
  abstract subscribe(
    orgId: string,
    actorId: string | null,
    fromSeq?: number,
    onPush?: () => void,
  ): EventsWatchSubscription;
}
