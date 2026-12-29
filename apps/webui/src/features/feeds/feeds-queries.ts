import type {
  CreateFeedBody,
  CreateFeedEntryBody,
  Feed,
  FeedCatalogResponse,
  FeedEntry,
  UpdateFeedBody,
  UpdateFeedPreferencesBody,
} from '@harnesys/contracts';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { watchFeedsChanged } from '@/shared/api/events';
import {
  createFeed,
  createFeedEntry,
  deleteFeed,
  deleteFeedAttachment,
  feedCatalogQueryKey,
  feedEntriesQueryKey,
  feedsQueryKey,
  fetchFeedCatalog,
  fetchFeedEntries,
  fetchFeeds,
  markFeedRead,
  setFeedArchived,
  updateFeed,
  updateFeedPreferences,
  uploadFeedAttachment,
} from '@/shared/api/feeds';
import { type CurrentUserView, currentUserQueryKey } from '@/shared/api/sessions';
import {
  applyFeedAttachmentAdded,
  applyFeedAttachmentRemoved,
  applyFeedChangedFrame,
  applyFeedCreated,
  applyFeedDeleted,
  applyFeedEntryCreated,
  applyFeedReadState,
  applyFeedUpdated,
} from './model/feed-sse-cache';

export function feedsQuery(orgId: string, options: { includeArchived?: boolean } = {}) {
  const includeArchived = options.includeArchived === true;
  return queryOptions({
    queryKey: feedsQueryKey(orgId, includeArchived),
    queryFn: () => fetchFeeds(orgId, { includeArchived }),
    enabled: Boolean(orgId),
  });
}

export function feedCatalogQuery(orgId: string) {
  return queryOptions({
    queryKey: feedCatalogQueryKey(orgId),
    queryFn: () => fetchFeedCatalog(orgId),
    enabled: Boolean(orgId),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function feedEntriesQuery(orgId: string, feedId: string) {
  return queryOptions({
    queryKey: feedEntriesQueryKey(orgId, feedId),
    queryFn: () => fetchFeedEntries(orgId, feedId),
    enabled: Boolean(orgId) && Boolean(feedId),
  });
}

export function useCreateFeed(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateFeedBody) => createFeed(orgId, body),
    onSuccess: (feed) => {
      applyFeedCreated(queryClient, orgId, feed);
    },
  });
}

export function useUpdateFeed(orgId: string, feedId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateFeedBody) => updateFeed(orgId, feedId, body),
    onSuccess: (feed) => {
      const previous = queryClient
        .getQueryData<Feed[]>(feedsQueryKey(orgId))
        ?.find((item) => item.id === feed.id);
      const rulesChanged =
        previous !== undefined && JSON.stringify(previous.rules) !== JSON.stringify(feed.rules);
      applyFeedUpdated(queryClient, orgId, feed, {
        preserveUnread: false,
        rulesChanged,
      });
    },
  });
}

export function useSetFeedArchived(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { feedId: string; archived: boolean }) =>
      setFeedArchived(orgId, input.feedId, input.archived),
    onSuccess: (feed) => {
      applyFeedUpdated(queryClient, orgId, feed, { preserveUnread: true });
    },
  });
}

export function useUpdateFeedPreferences(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateFeedPreferencesBody) => updateFeedPreferences(orgId, body),
    onSuccess: (result) => {
      queryClient.setQueryData<Feed[]>(feedsQueryKey(orgId), result.items);
    },
  });
}

export function useDeleteFeed(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (feedId: string) => deleteFeed(orgId, feedId),
    onSuccess: (_data, feedId) => {
      applyFeedDeleted(queryClient, orgId, feedId);
    },
  });
}

export function useCreateFeedEntry(orgId: string, feedId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateFeedEntryBody) => createFeedEntry(orgId, feedId, body),
    onSuccess: (entry) => {
      applyFeedEntryCreated(queryClient, orgId, feedId, entry);
    },
  });
}

export function useUploadFeedAttachment(orgId: string, feedId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { entryId: string; file: File }) =>
      uploadFeedAttachment(orgId, input.entryId, input.file),
    onSuccess: (attachment, input) => {
      applyFeedAttachmentAdded(queryClient, orgId, feedId, input.entryId, attachment);
    },
  });
}

export function useDeleteFeedAttachment(orgId: string, feedId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { entryId: string; attachmentId: string }) =>
      deleteFeedAttachment(orgId, input.entryId, input.attachmentId),
    onSuccess: (_data, input) => {
      applyFeedAttachmentRemoved(queryClient, orgId, feedId, input.entryId, input.attachmentId);
    },
  });
}

export function useMarkFeedRead(orgId: string, feedId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (entryId?: string) => markFeedRead(orgId, feedId, entryId),
    onSuccess: (result) => {
      applyFeedReadState(queryClient, orgId, feedId, result.unreadCount);
    },
  });
}

/**
 * Keep feed lists and entry timelines live via the `feeds-changed` SSE topic.
 * Frames carry the changed feed/entry payload, so cache updates happen in
 * place without refetching over HTTP. Mounted once for the active org.
 */
export function useFeedsWatch(orgId: string | undefined): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!orgId) {
      return;
    }
    return watchFeedsChanged(orgId, (frame) => {
      const capabilities = queryClient.getQueryData<CurrentUserView>(
        currentUserQueryKey(orgId),
      )?.capabilities;
      applyFeedChangedFrame(queryClient, orgId, frame, {
        ...(capabilities === undefined ? {} : { capabilities }),
      });
    });
  }, [orgId, queryClient]);
}

export type { Feed, FeedCatalogResponse, FeedEntry };
