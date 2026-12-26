import type {
  ListThreadMessageRatingsResponse,
  ThreadMessageRating,
  ThreadMessageRatingValue,
} from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { apiJson } from './client';
import { requireOrgId, threadsBase } from './threads';

export function threadMessageRatingsQueryKey(orgId: string, threadId: string) {
  return ['orgs', orgId, 'threads', threadId, 'message-ratings'] as const;
}

export function fetchThreadMessageRatings(
  orgId: string,
  threadId: string,
): Promise<ListThreadMessageRatingsResponse> {
  return apiJson<ListThreadMessageRatingsResponse>(
    `${threadsBase(orgId)}/${encodeURIComponent(threadId)}/message-ratings`,
  );
}

export function threadMessageRatingsQuery(orgId: string, threadId: string) {
  return queryOptions({
    queryKey: threadMessageRatingsQueryKey(orgId, threadId),
    queryFn: () => fetchThreadMessageRatings(orgId, threadId),
    enabled: Boolean(orgId) && Boolean(threadId),
  });
}

function ratingPath(threadId: string, threadSeq: number): string {
  const orgId = requireOrgId();
  return `${threadsBase(orgId)}/${encodeURIComponent(threadId)}/messages/${encodeURIComponent(String(threadSeq))}/rating`;
}

export function setThreadMessageRating(
  threadId: string,
  threadSeq: number,
  value: ThreadMessageRatingValue,
): Promise<ThreadMessageRating> {
  return apiJson<ThreadMessageRating>(ratingPath(threadId, threadSeq), {
    method: 'PUT',
    body: JSON.stringify({ value }),
  });
}

export function clearThreadMessageRating(threadId: string, threadSeq: number): Promise<void> {
  return apiJson<void>(ratingPath(threadId, threadSeq), { method: 'DELETE' });
}
