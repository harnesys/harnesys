import type {
  EventsWatchFeedsFrame,
  Feed,
  FeedAttachment,
  FeedEntry,
  ListFeedEntriesResponse,
} from '@harnesys/contracts';
import type { QueryClient } from '@tanstack/react-query';
import { feedEntriesQueryKey, feedsQueryKey } from '@/shared/api/feeds';

export interface FeedViewerContext {
  capabilities?: readonly string[];
}

function canManageShared(capabilities: readonly string[] | undefined): boolean | undefined {
  return capabilities === undefined ? undefined : capabilities.includes('org.update');
}

function feedForViewer(
  feed: Feed,
  existing: Feed | undefined,
  capabilities: readonly string[] | undefined,
  preserveUnread: boolean,
  preserveSubscribed: boolean,
): Feed {
  const editable =
    feed.visibility === 'org'
      ? (canManageShared(capabilities) ?? existing?.canEdit ?? feed.canEdit)
      : feed.canEdit;
  const deletable =
    feed.visibility === 'org'
      ? (canManageShared(capabilities) ?? existing?.canDelete ?? feed.canDelete)
      : feed.canDelete;
  return {
    ...feed,
    canEdit: editable,
    canDelete: deletable,
    subscribed:
      preserveSubscribed && existing !== undefined ? existing.subscribed : feed.subscribed,
    unreadCount: preserveUnread && existing ? existing.unreadCount : feed.unreadCount,
  };
}

export function applyFeedCreated(
  queryClient: QueryClient,
  orgId: string,
  feed: Feed,
  context: FeedViewerContext = {},
): void {
  queryClient.setQueryData<Feed[]>(feedsQueryKey(orgId), (prev) => {
    if (!prev) {
      return prev;
    }
    const existing = prev.find((item) => item.id === feed.id);
    if (existing) {
      return prev.map((item) =>
        item.id === feed.id ? feedForViewer(feed, item, context.capabilities, true, false) : item,
      );
    }
    return [...prev, feedForViewer(feed, undefined, context.capabilities, false, false)];
  });
}

export function applyFeedUpdated(
  queryClient: QueryClient,
  orgId: string,
  feed: Feed,
  options: {
    preserveUnread?: boolean;
    rulesChanged?: boolean;
    context?: FeedViewerContext;
  } = {},
): void {
  const preserveUnread = options.preserveUnread ?? true;
  const capabilities = options.context?.capabilities;
  let updatedExisting = false;
  queryClient.setQueryData<Feed[]>(feedsQueryKey(orgId), (prev) => {
    if (!prev) {
      return prev;
    }
    return prev.map((item) => {
      if (item.id !== feed.id) {
        return item;
      }
      updatedExisting = true;
      return feedForViewer(feed, item, capabilities, preserveUnread, true);
    });
  });
  if (options.rulesChanged && updatedExisting) {
    // Rebuilt feed membership and per-viewer unread counts are viewer-specific;
    // refetch only that feed's entries and the list summary.
    void queryClient.invalidateQueries({ queryKey: feedEntriesQueryKey(orgId, feed.id) });
    void queryClient.invalidateQueries({ queryKey: feedsQueryKey(orgId) });
  }
}

export function applyFeedDeleted(queryClient: QueryClient, orgId: string, feedId: string): void {
  queryClient.setQueryData<Feed[]>(feedsQueryKey(orgId), (prev) =>
    prev ? prev.filter((feed) => feed.id !== feedId) : prev,
  );
  queryClient.removeQueries({ queryKey: feedEntriesQueryKey(orgId, feedId) });
}

function sortEntries(items: FeedEntry[]): FeedEntry[] {
  return [...items].sort(
    (left, right) =>
      right.occurredAt.localeCompare(left.occurredAt) || right.id.localeCompare(left.id),
  );
}

function latestEntryAt(current: string | null, occurredAt: string): string {
  if (current === null || occurredAt > current) {
    return occurredAt;
  }
  return current;
}

export function applyFeedEntryCreated(
  queryClient: QueryClient,
  orgId: string,
  feedId: string,
  entry: FeedEntry,
): void {
  const entriesKey = feedEntriesQueryKey(orgId, feedId);
  const cached = queryClient.getQueryData<ListFeedEntriesResponse>(entriesKey);
  if (cached?.items.some((item) => item.id === entry.id)) {
    return;
  }
  if (cached) {
    queryClient.setQueryData<ListFeedEntriesResponse>(entriesKey, {
      ...cached,
      items: sortEntries([entry, ...cached.items]),
    });
  }
  queryClient.setQueryData<Feed[]>(feedsQueryKey(orgId), (prev) =>
    prev?.map((feed) =>
      feed.id === feedId
        ? {
            ...feed,
            unreadCount: feed.unreadCount + 1,
            lastEntryAt: latestEntryAt(feed.lastEntryAt, entry.occurredAt),
          }
        : feed,
    ),
  );
}

export function applyFeedEntryUpdated(
  queryClient: QueryClient,
  orgId: string,
  feedId: string,
  entry: FeedEntry,
): void {
  const entriesKey = feedEntriesQueryKey(orgId, feedId);
  queryClient.setQueryData<ListFeedEntriesResponse>(entriesKey, (prev) =>
    prev
      ? {
          ...prev,
          items: prev.items.map((item) => (item.id === entry.id ? entry : item)),
        }
      : prev,
  );
}

export function applyFeedAttachmentAdded(
  queryClient: QueryClient,
  orgId: string,
  feedId: string,
  entryId: string,
  attachment: FeedAttachment,
): void {
  const entriesKey = feedEntriesQueryKey(orgId, feedId);
  queryClient.setQueryData<ListFeedEntriesResponse>(entriesKey, (prev) =>
    prev
      ? {
          ...prev,
          items: prev.items.map((item) =>
            item.id === entryId && !item.attachments.some((row) => row.id === attachment.id)
              ? { ...item, attachments: [...item.attachments, attachment] }
              : item,
          ),
        }
      : prev,
  );
}

export function applyFeedAttachmentRemoved(
  queryClient: QueryClient,
  orgId: string,
  feedId: string,
  entryId: string,
  attachmentId: string,
): void {
  const entriesKey = feedEntriesQueryKey(orgId, feedId);
  queryClient.setQueryData<ListFeedEntriesResponse>(entriesKey, (prev) =>
    prev
      ? {
          ...prev,
          items: prev.items.map((item) =>
            item.id === entryId
              ? {
                  ...item,
                  attachments: item.attachments.filter((row) => row.id !== attachmentId),
                }
              : item,
          ),
        }
      : prev,
  );
}

export function applyFeedReadState(
  queryClient: QueryClient,
  orgId: string,
  feedId: string,
  unreadCount: number,
): void {
  queryClient.setQueryData<Feed[]>(feedsQueryKey(orgId), (prev) =>
    prev?.map((feed) => (feed.id === feedId ? { ...feed, unreadCount } : feed)),
  );
}

export function applyFeedChangedFrame(
  queryClient: QueryClient,
  orgId: string,
  frame: EventsWatchFeedsFrame,
  context: FeedViewerContext = {},
): void {
  switch (frame.reason) {
    case 'feed-created':
      applyFeedCreated(queryClient, orgId, frame.feed, context);
      return;
    case 'feed-updated':
      applyFeedUpdated(queryClient, orgId, frame.feed, {
        preserveUnread: true,
        rulesChanged: frame.rulesChanged,
        context,
      });
      return;
    case 'feed-deleted':
      applyFeedDeleted(queryClient, orgId, frame.feedId);
      return;
    case 'entry-created':
      applyFeedEntryCreated(queryClient, orgId, frame.feedId, frame.entry);
      return;
    case 'entry-updated':
      applyFeedEntryUpdated(queryClient, orgId, frame.feedId, frame.entry);
      return;
    case 'read-state-changed':
      applyFeedReadState(queryClient, orgId, frame.feedId, frame.unreadCount);
      return;
  }
}
