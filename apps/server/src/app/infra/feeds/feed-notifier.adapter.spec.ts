import { describe, expect, test } from 'bun:test';
import type { Feed, FeedEntry } from '@harnesys/contracts';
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

const CREATED_AT = '2026-01-01T00:00:00.000Z';

const FEED: Feed = {
  id: 'feed-1',
  name: 'Personal',
  description: '',
  icon: 'rss',
  color: null,
  visibility: 'personal',
  ownerActorId: 'actor-1',
  rules: {
    include: {
      eventTypes: [],
      categories: [],
      severities: [],
      sourceIds: [],
      boardIds: [],
      workflowIds: [],
      agentIds: [],
      actorIds: [],
      tags: [],
    },
    exclude: {
      eventTypes: [],
      categories: [],
      severities: [],
      sourceIds: [],
      boardIds: [],
      workflowIds: [],
      agentIds: [],
      actorIds: [],
      tags: [],
    },
  },
  canEdit: true,
  canDelete: true,
  subscribed: true,
  unreadCount: 1,
  lastEntryAt: CREATED_AT,
  createdAt: CREATED_AT,
  updatedAt: CREATED_AT,
  archivedAt: null,
};

const ENTRY: FeedEntry = {
  id: 'entry-1',
  eventType: 'agent.post',
  category: 'agents',
  title: 'Report',
  body: '',
  blocks: [],
  severity: 'info',
  facets: {
    eventType: 'agent.post',
    category: 'agents',
    severity: 'info',
    sourceId: null,
    boardId: null,
    workflowId: null,
    agentId: 'agent-1',
    actorId: null,
    tags: [],
  },
  refs: {
    threadId: null,
    issueId: null,
    boardId: null,
    workflowId: null,
    workflowRunId: null,
    sourceId: null,
    approvalId: null,
  },
  actorId: 'actor-agent-1',
  actorKind: 'agent',
  actorLabel: 'Agent One',
  occurredAt: CREATED_AT,
  createdAt: CREATED_AT,
  attachments: [],
};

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
  test('emits host metadata and actor-scoped entry SSE payload without refetch fields', () => {
    const bus = new RecordingEventBus();
    const hub = new RecordingWatchHub();
    const adapter = new FeedNotifierAdapter(bus, hub);

    adapter.changed({
      orgId: 'org-1',
      reason: 'entry-created',
      feedId: FEED.id,
      entry: ENTRY,
      audienceActorIds: ['actor-1'],
    });

    const frame = {
      orgId: 'org-1',
      reason: 'entry-created',
      feedId: FEED.id,
      entry: ENTRY,
    };
    expect(bus.published).toEqual([
      {
        orgId: 'org-1',
        name: FEEDS_CHANGED_EVENT,
        payload: {
          orgId: 'org-1',
          reason: 'entry-created',
          feedId: FEED.id,
          entryId: ENTRY.id,
        },
      },
    ]);
    expect(hub.frames).toEqual([
      {
        orgId: 'org-1',
        topic: 'feeds-changed',
        data: frame,
        audience: { kind: 'actors', actorIds: ['actor-1'] },
      },
    ]);
  });

  test('org feed updates broadcast to the whole org with the full feed payload', () => {
    const bus = new RecordingEventBus();
    const hub = new RecordingWatchHub();
    const adapter = new FeedNotifierAdapter(bus, hub);
    const orgFeed = { ...FEED, visibility: 'org' as const, ownerActorId: null };

    adapter.changed({
      orgId: 'org-1',
      reason: 'feed-updated',
      feed: orgFeed,
      rulesChanged: true,
    });

    expect(hub.frames).toEqual([
      {
        orgId: 'org-1',
        topic: 'feeds-changed',
        data: { orgId: 'org-1', reason: 'feed-updated', feed: orgFeed, rulesChanged: true },
      },
    ]);
  });
});
