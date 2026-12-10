import { Injectable } from '@harnesys/brix';
import type { DeskEvent } from '@harnesys/studio-shared';
import { type DeskEventListener, DeskEventsPort } from '../../domain/desk/desk-events.port.ts';
import type { EventsWatchAudience } from '../../domain/events-watch/events-watch-audience.ts';

@Injectable()
export class DeskEventsAdapter extends DeskEventsPort {
  private readonly listeners = new Set<DeskEventListener>();

  subscribe(listener: DeskEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(orgId: string, event: DeskEvent, audience?: EventsWatchAudience): void {
    for (const listener of this.listeners) {
      try {
        listener(orgId, event, audience);
      } catch {
        // listener errors must not break emit fan-out
      }
    }
  }
}
