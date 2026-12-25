import { Injectable } from '@harnesys/brix';
import type { EventsWatchFeedsFrame } from '@harnesys/contracts';
import { EventBusPort } from '../../domain/events/event-bus.port.ts';
import type { EventsWatchAudience } from '../../domain/events-watch/events-watch-audience.ts';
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
    const { orgId, audienceActorIds } = event;
    const frame = toWatchFrame(event);
    this.events.publish(orgId, FEEDS_CHANGED_EVENT, {
      orgId,
      reason: event.reason,
      feedId: feedIdOf(event),
      entryId: entryIdOf(event),
    });
    const audience: EventsWatchAudience | undefined =
      audienceActorIds === undefined
        ? undefined
        : { kind: 'actors', actorIds: [...audienceActorIds] };
    this.watchHub.publish(orgId, FEEDS_CHANGED_TOPIC, frame, audience);
  }
}

function toWatchFrame(event: FeedChangedEvent): EventsWatchFeedsFrame {
  switch (event.reason) {
    case 'feed-created':
      return { orgId: event.orgId, reason: event.reason, feed: event.feed };
    case 'feed-updated':
      return {
        orgId: event.orgId,
        reason: event.reason,
        feed: event.feed,
        rulesChanged: event.rulesChanged,
      };
    case 'feed-deleted':
      return { orgId: event.orgId, reason: event.reason, feedId: event.feedId };
    case 'entry-created':
    case 'entry-updated':
      return {
        orgId: event.orgId,
        reason: event.reason,
        feedId: event.feedId,
        entry: event.entry,
      };
    case 'read-state-changed':
      return {
        orgId: event.orgId,
        reason: event.reason,
        feedId: event.feedId,
        entryId: event.entryId,
        unreadCount: event.unreadCount,
      };
  }
}

function feedIdOf(event: FeedChangedEvent): string {
  if (event.reason === 'feed-created' || event.reason === 'feed-updated') {
    return event.feed.id;
  }
  return event.feedId;
}

function entryIdOf(event: FeedChangedEvent): string | null {
  if (event.reason === 'entry-created' || event.reason === 'entry-updated') {
    return event.entry.id;
  }
  if (event.reason === 'read-state-changed') {
    return event.entryId;
  }
  return null;
}
