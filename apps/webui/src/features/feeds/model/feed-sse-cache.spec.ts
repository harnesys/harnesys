import { describe, expect, test } from 'bun:test';
import type { Feed, FeedEntry, ListFeedEntriesResponse } from '@harnesys/contracts';
import { QueryClient } from '@tanstack/react-query';
import { feedEntriesQueryKey, feedsQueryKey } from '@/shared/api/feeds';
import { applyFeedChangedFrame, applyFeedEntryCreated, applyFeedReadState } from './feed-sse-cache';

const ORG = 'org-1';
const AT = '2026-01-01T00:00:00.000Z';

function emptyMatcher() {
  return {
    eventTypes: [],
    categories: [],
    severities: [],
    sourceIds: [],
    boardIds: [],
    workflowIds: [],
    agentIds: [],
    actorIds: [],
    tags: [],
  };
}

function makeFeed(patch: Partial<Feed> = {}): Feed {
  return {
    id: 'feed-1',
    name: 'Agent reports',
    description: '',
    icon: 'rss',
    color: null,
    visibility: 'org',
    ownerActorId: null,
    rules: { include: emptyMatcher(), exclude: emptyMatcher() },
    canEdit: true,
    canDelete: true,
    subscribed: true,
    unreadCount: 0,
    lastEntryAt: null,
    createdAt: AT,
    updatedAt: AT,
    archivedAt: null,
    ...patch,
  };
}

function makeEntry(patch: Partial<FeedEntry> = {}): FeedEntry {
  return {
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
    occurredAt: AT,
    createdAt: AT,
    attachments: [],
    ...patch,
  };
}

describe('feed SSE cache patches', () => {
  test('entry-created prepends the entry and increments unread once', () => {
    const queryClient = new QueryClient();
    const feed = makeFeed({ unreadCount: 2 });
    queryClient.setQueryData<Feed[]>(feedsQueryKey(ORG), [feed]);
    queryClient.setQueryData<ListFeedEntriesResponse>(feedEntriesQueryKey(ORG, feed.id), {
      items: [makeEntry({ id: 'older', occurredAt: '2025-12-31T00:00:00.000Z' })],
      nextCursor: null,
    });
    const entry = makeEntry({ occurredAt: '2026-01-01T00:00:00.000Z' });

    applyFeedChangedFrame(
      queryClient,
      ORG,
      { orgId: ORG, reason: 'entry-created', feedId: feed.id, entry },
      { capabilities: ['desk.read'] },
    );
    applyFeedEntryCreated(queryClient, ORG, feed.id, entry);

    expect(
      queryClient
        .getQueryData<ListFeedEntriesResponse>(feedEntriesQueryKey(ORG, feed.id))
        ?.items.map((item) => item.id),
    ).toEqual(['entry-1', 'older']);
    expect(queryClient.getQueryData<Feed[]>(feedsQueryKey(ORG))?.[0]).toMatchObject({
      unreadCount: 3,
      lastEntryAt: entry.occurredAt,
    });
  });

  test('feed-created derives org editability from capabilities and updates preserve unread', () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData<Feed[]>(feedsQueryKey(ORG), []);
    const feed = makeFeed({ unreadCount: 1, canEdit: true });

    applyFeedChangedFrame(
      queryClient,
      ORG,
      { orgId: ORG, reason: 'feed-created', feed },
      { capabilities: ['desk.read'] },
    );
    expect(queryClient.getQueryData<Feed[]>(feedsQueryKey(ORG))?.[0]).toMatchObject({
      id: feed.id,
      canEdit: false,
      canDelete: false,
      unreadCount: 1,
    });

    applyFeedChangedFrame(queryClient, ORG, {
      orgId: ORG,
      reason: 'feed-updated',
      feed: { ...feed, name: 'Renamed', unreadCount: 9 },
      rulesChanged: false,
    });
    expect(queryClient.getQueryData<Feed[]>(feedsQueryKey(ORG))?.[0]).toMatchObject({
      name: 'Renamed',
      unreadCount: 1,
    });
  });

  test('feed-updated preserves the viewer subscription while feed-created uses incoming', () => {
    const queryClient = new QueryClient();
    const feed = makeFeed({ subscribed: false, unreadCount: 2 });
    queryClient.setQueryData<Feed[]>(feedsQueryKey(ORG), [feed]);

    applyFeedChangedFrame(queryClient, ORG, {
      orgId: ORG,
      reason: 'feed-updated',
      feed: { ...feed, name: 'Renamed', subscribed: true, unreadCount: 9 },
      rulesChanged: false,
    });
    expect(queryClient.getQueryData<Feed[]>(feedsQueryKey(ORG))?.[0]).toMatchObject({
      name: 'Renamed',
      subscribed: false,
      unreadCount: 2,
    });

    const created = makeFeed({ id: 'feed-2', subscribed: true });
    applyFeedChangedFrame(queryClient, ORG, {
      orgId: ORG,
      reason: 'feed-created',
      feed: created,
    });
    expect(
      queryClient.getQueryData<Feed[]>(feedsQueryKey(ORG))?.find((item) => item.id === created.id),
    ).toMatchObject({ subscribed: true });
  });

  test('read-state and delete frames patch the list and drop entries', () => {
    const queryClient = new QueryClient();
    const feed = makeFeed({ unreadCount: 4 });
    queryClient.setQueryData<Feed[]>(feedsQueryKey(ORG), [feed]);
    queryClient.setQueryData<ListFeedEntriesResponse>(feedEntriesQueryKey(ORG, feed.id), {
      items: [makeEntry()],
      nextCursor: null,
    });

    applyFeedReadState(queryClient, ORG, feed.id, 0);
    expect(queryClient.getQueryData<Feed[]>(feedsQueryKey(ORG))?.[0]?.unreadCount).toBe(0);

    applyFeedChangedFrame(queryClient, ORG, {
      orgId: ORG,
      reason: 'feed-deleted',
      feedId: feed.id,
    });
    expect(queryClient.getQueryData<Feed[]>(feedsQueryKey(ORG))).toEqual([]);
    expect(
      queryClient.getQueryData<ListFeedEntriesResponse>(feedEntriesQueryKey(ORG, feed.id)),
    ).toBeUndefined();
  });
});
