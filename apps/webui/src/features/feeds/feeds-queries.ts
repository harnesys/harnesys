import type {
  CreateFeedBody,
  CreateFeedEntryBody,
  Feed,
  FeedCatalogResponse,
  FeedEntry,
  UpdateFeedBody,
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
  updateFeed,
  uploadFeedAttachment,
} from '@/shared/api/feeds';

export function feedsQuery(orgId: string) {
  return queryOptions({
    queryKey: feedsQueryKey(orgId),
    queryFn: () => fetchFeeds(orgId),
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

export function useFeedsInvalidator(orgId: string) {
  const queryClient = useQueryClient();
  return {
    invalidateList: () => {
      void queryClient.invalidateQueries({ queryKey: feedsQueryKey(orgId) });
    },
    invalidateEntries: (feedId: string) => {
      void queryClient.invalidateQueries({ queryKey: feedEntriesQueryKey(orgId, feedId) });
    },
    invalidateAllEntries: () => {
      void queryClient.invalidateQueries({
        queryKey: ['feeds', 'entries', orgId],
      });
    },
  };
}

export function useCreateFeed(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateFeedBody) => createFeed(orgId, body),
    onSuccess: (feed) => {
      queryClient.setQueryData<Feed[]>(feedsQueryKey(orgId), (prev) => {
        if (!prev) {
          return prev;
        }
        return prev.some((item) => item.id === feed.id)
          ? prev.map((item) => (item.id === feed.id ? feed : item))
          : [...prev, feed];
      });
      void queryClient.invalidateQueries({ queryKey: feedsQueryKey(orgId) });
    },
  });
}

export function useUpdateFeed(orgId: string, feedId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateFeedBody) => updateFeed(orgId, feedId, body),
    onSuccess: (feed) => {
      queryClient.setQueryData<Feed[]>(feedsQueryKey(orgId), (prev) =>
        prev?.map((item) => (item.id === feed.id ? feed : item)),
      );
      void queryClient.invalidateQueries({ queryKey: feedsQueryKey(orgId) });
      void queryClient.invalidateQueries({ queryKey: feedEntriesQueryKey(orgId, feedId) });
    },
  });
}

export function useDeleteFeed(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (feedId: string) => deleteFeed(orgId, feedId),
    onSuccess: (_data, feedId) => {
      queryClient.setQueryData<Feed[]>(feedsQueryKey(orgId), (prev) =>
        prev ? prev.filter((item) => item.id !== feedId) : prev,
      );
      void queryClient.removeQueries({ queryKey: feedEntriesQueryKey(orgId, feedId) });
      void queryClient.invalidateQueries({ queryKey: feedsQueryKey(orgId) });
    },
  });
}

export function useCreateFeedEntry(orgId: string, feedId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateFeedEntryBody) => createFeedEntry(orgId, feedId, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: feedEntriesQueryKey(orgId, feedId) });
      void queryClient.invalidateQueries({ queryKey: feedsQueryKey(orgId) });
    },
  });
}

export function useUploadFeedAttachment(orgId: string, feedId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { entryId: string; file: File }) =>
      uploadFeedAttachment(orgId, input.entryId, input.file),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: feedEntriesQueryKey(orgId, feedId) });
    },
  });
}

export function useDeleteFeedAttachment(orgId: string, feedId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { entryId: string; attachmentId: string }) =>
      deleteFeedAttachment(orgId, input.entryId, input.attachmentId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: feedEntriesQueryKey(orgId, feedId) });
    },
  });
}

export function useMarkFeedRead(orgId: string, feedId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (entryId?: string) => markFeedRead(orgId, feedId, entryId),
    onSuccess: (result) => {
      queryClient.setQueryData<Feed[]>(feedsQueryKey(orgId), (prev) =>
        prev?.map((item) =>
          item.id === feedId ? { ...item, unreadCount: result.unreadCount } : item,
        ),
      );
    },
  });
}

/**
 * Keep feed lists and entry timelines live via the `feeds-changed` SSE topic.
 * Multiple mounted subscribers share the single event stream.
 */
export function useFeedsWatch(orgId: string | undefined): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!orgId) {
      return;
    }
    const invalidateList = () => {
      void queryClient.invalidateQueries({ queryKey: feedsQueryKey(orgId) });
    };
    const invalidateAllEntries = () => {
      void queryClient.invalidateQueries({ queryKey: ['feeds', 'entries', orgId] });
    };
    return watchFeedsChanged(
      orgId,
      (frame) => {
        const invalidateEntryFeed = () => {
          if (frame.feedId) {
            void queryClient.invalidateQueries({
              queryKey: feedEntriesQueryKey(orgId, frame.feedId),
            });
          } else {
            invalidateAllEntries();
          }
        };
        switch (frame.reason) {
          case 'feed-created':
            invalidateList();
            invalidateAllEntries();
            break;
          case 'feed-updated':
            invalidateList();
            invalidateAllEntries();
            break;
          case 'feed-deleted':
            if (frame.feedId) {
              queryClient.removeQueries({ queryKey: feedEntriesQueryKey(orgId, frame.feedId) });
            }
            invalidateList();
            invalidateAllEntries();
            break;
          case 'entry-created':
            invalidateEntryFeed();
            invalidateList();
            break;
          case 'read-state-changed':
            invalidateList();
            break;
        }
      },
      {
        onOpen: () => {
          // Catch up on events missed while the SSE connection was closed.
          invalidateList();
          invalidateAllEntries();
        },
      },
    );
  }, [orgId, queryClient]);
}

export type { Feed, FeedCatalogResponse, FeedEntry };
