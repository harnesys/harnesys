import { Injectable } from '@harnesys/brix';
import { EventBusPort } from '../../domain/events/event-bus.port.ts';
import { EventsWatchHubPort } from '../../domain/events-watch/events-watch-hub.port.ts';
import type { FeedChangedEvent } from '../../domain/feeds/feed-notifier.port.ts';
import { FeedNotifierPort } from '../../domain/feeds/feed-notifier.port.ts';

export const FEEDS_CHANGED_EVENT = 'platform:feeds:changed';

const FEEDS_CHANGED_TOPIC = 'feeds-changed';

@Injectable()
export class FeedNotifierAdapter extends FeedNotifierPort {
  constructor(
    private readonly events: EventBusPort,
    private readonly watchHub: EventsWatchHubPort,
  ) {
    super();
  }

  override changed(event: FeedChangedEvent): void {
    const frame = {
      orgId: event.orgId,
      reason: event.reason,
      feedId: event.feedId,
      entryId: event.entryId,
    };
    this.events.publish(event.orgId, FEEDS_CHANGED_EVENT, frame);
    this.watchHub.publish(event.orgId, FEEDS_CHANGED_TOPIC, frame);
  }
}
