import { describe, expect, test } from 'bun:test';
import type { Feed, FeedVisibility } from '@harnesys/contracts';
import { moveFeed, setFeedSubscribed } from './feed-manage';

const NOW = '2026-01-01T00:00:00.000Z';

function makeFeed(id: string, visibility: FeedVisibility = 'org'): Feed {
  return {
    id,
    name: id,
    description: '',
    icon: 'rss',
    color: null,
    visibility,
    ownerActorId: visibility === 'personal' ? 'actor-1' : null,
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
    unreadCount: 0,
    lastEntryAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    archivedAt: null,
  };
}

describe('feed manage helpers', () => {
  test('moveFeed swaps adjacent rows and ignores edge moves', () => {
    const feeds = [makeFeed('a'), makeFeed('b'), makeFeed('c')];
    expect(moveFeed(feeds, 'b', 'up').map((feed) => feed.id)).toEqual(['b', 'a', 'c']);
    expect(moveFeed(feeds, 'b', 'down').map((feed) => feed.id)).toEqual(['a', 'c', 'b']);
    expect(moveFeed(feeds, 'a', 'up').map((feed) => feed.id)).toEqual(['a', 'b', 'c']);
    expect(moveFeed(feeds, 'missing', 'down').map((feed) => feed.id)).toEqual(['a', 'b', 'c']);
  });

  test('setFeedSubscribed toggles shared feeds and never hides personal feeds', () => {
    const shared = makeFeed('shared');
    const personal = makeFeed('personal', 'personal');
    expect(setFeedSubscribed([], shared, false)).toEqual(['shared']);
    expect(setFeedSubscribed(['shared'], shared, false)).toEqual(['shared']);
    expect(setFeedSubscribed(['shared'], shared, true)).toEqual([]);
    expect(setFeedSubscribed([], personal, false)).toEqual([]);
    expect(setFeedSubscribed(['personal'], personal, true)).toEqual(['personal']);
  });
});
