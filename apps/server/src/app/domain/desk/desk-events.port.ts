import type { DeskEvent } from '@harnesys/studio-shared';
import type { EventsWatchAudience } from '../events-watch/events-watch-audience.ts';

export type DeskEventListener = (
  orgId: string,
  event: DeskEvent,
  audience?: EventsWatchAudience,
) => void;

export abstract class DeskEventsPort {
  abstract subscribe(listener: DeskEventListener): () => void;
  abstract emit(orgId: string, event: DeskEvent, audience?: EventsWatchAudience): void;
}
