import { describe, expect, test } from 'bun:test';
import type { EventsWatchResyncReason } from '@harnesys/studio-shared';
import {
  EventBusPort,
  type HostEventHandler,
  type HostEventSubscription,
} from '../../domain/events/event-bus.port.ts';
import type { EventsWatchAudience } from '../../domain/events-watch/events-watch-audience.ts';
import {
  EventsWatchHubPort,
  type EventsWatchSubscription,
} from '../../domain/events-watch/events-watch-hub.port.ts';
import { FEEDS_CHANGED_EVENT, FeedNotifierAdapter } from './feed-notifier.adapter.ts';

class RecordingEventBus extends EventBusPort {
  readonly published: Array<{ orgId: string; name: string; payload: unknown }> = [];

  override publish(orgId: string, name: string, payload: unknown): void {
    this.published.push({ orgId, name, payload });
  }

  override subscribe(
    _orgId: string,
    _patterns: readonly string[],
    _handler: HostEventHandler,
  ): HostEventSubscription {
    return { close: () => undefined };
  }
}

class RecordingWatchHub extends EventsWatchHubPort {
  readonly frames: Array<{
    orgId: string;
    topic: string;
    data: unknown;
    audience?: EventsWatchAudience;
  }> = [];

  override publish(
    orgId: string,
    topic: string,
    data: unknown,
    audience?: EventsWatchAudience,
  ): void {
    this.frames.push({
      orgId,
      topic,
      data,
      ...(audience === undefined ? {} : { audience }),
    });
  }

  override resync(_orgId: string, _reason: EventsWatchResyncReason): void {}

  override subscribe(): EventsWatchSubscription {
    return { drain: () => [], close: () => undefined };
  }
}

describe('FeedNotifierAdapter', () => {
  test('emits the host event and the feeds-changed SSE frame', () => {
    const bus = new RecordingEventBus();
    const hub = new RecordingWatchHub();
    const adapter = new FeedNotifierAdapter(bus, hub);
    const event = {
      orgId: 'org-1',
      reason: 'entry-created' as const,
      feedId: 'feed-1',
      entryId: 'entry-1',
    };

    adapter.changed(event);

    expect(bus.published).toEqual([{ orgId: 'org-1', name: FEEDS_CHANGED_EVENT, payload: event }]);
    expect(hub.frames).toEqual([{ orgId: 'org-1', topic: 'feeds-changed', data: event }]);
  });
});
