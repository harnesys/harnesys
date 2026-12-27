import type {
  CreateFeedBody,
  CreateFeedEntryBody,
  Feed,
  FeedAttachment,
  FeedCatalogResponse,
  FeedEntry,
  ListFeedEntriesResponse,
  ListFeedsResponse,
  MarkFeedReadResponse,
  UpdateFeedBody,
  UpdateFeedPreferencesBody,
} from '@harnesys/contracts';
import { getActiveOrgId } from './active-org';
import { ApiError, apiJson, apiUrl } from './client';
import { authenticatedFetch } from './session';

function requireOrgId(orgId?: string): string {
  const resolved = orgId ?? getActiveOrgId();
  if (!resolved) {
    throw new ApiError(400, 'No active organization');
  }
  return resolved;
}

export function feedsBase(orgId?: string): string {
  return `/api/orgs/${encodeURIComponent(requireOrgId(orgId))}/feeds`;
}

function feedUrl(orgId: string, feedId: string): string {
  return `${feedsBase(orgId)}/${encodeURIComponent(feedId)}`;
}

function feedEntriesUrl(orgId: string, feedId: string): string {
  return `${feedUrl(orgId, feedId)}/entries`;
}

function feedEntryUrl(orgId: string, entryId: string): string {
  return `${feedsBase(orgId)}/entries/${encodeURIComponent(entryId)}`;
}

function feedAttachmentPath(orgId: string, entryId: string, attachmentId: string): string {
  return `${feedEntryUrl(orgId, entryId)}/attachments/${encodeURIComponent(attachmentId)}`;
}

export function feedsQueryKey(orgId: string, includeArchived = false) {
  return includeArchived
    ? (['feeds', 'list', orgId, 'archived'] as const)
    : (['feeds', 'list', orgId] as const);
}

export function feedCatalogQueryKey(orgId: string) {
  return ['feeds', 'catalog', orgId] as const;
}

export function feedEntriesQueryKey(orgId: string, feedId: string) {
  return ['feeds', 'entries', orgId, feedId] as const;
}

export interface ListFeedsOptions {
  includeArchived?: boolean;
}

export async function fetchFeeds(orgId: string, options: ListFeedsOptions = {}): Promise<Feed[]> {
  const query = options.includeArchived ? '?includeArchived=true' : '';
  const res = await apiJson<ListFeedsResponse>(`${feedsBase(orgId)}${query}`);
  return res.items;
}

export function createFeed(orgId: string, body: CreateFeedBody): Promise<Feed> {
  return apiJson<Feed>(feedsBase(orgId), {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function fetchFeed(orgId: string, feedId: string): Promise<Feed> {
  return apiJson<Feed>(feedUrl(orgId, feedId));
}

export function updateFeed(orgId: string, feedId: string, body: UpdateFeedBody): Promise<Feed> {
  return apiJson<Feed>(feedUrl(orgId, feedId), {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function setFeedArchived(orgId: string, feedId: string, archived: boolean): Promise<Feed> {
  const action = archived ? 'archive' : 'unarchive';
  return apiJson<Feed>(`${feedUrl(orgId, feedId)}/${action}`, { method: 'PATCH' });
}

export function deleteFeed(orgId: string, feedId: string): Promise<void> {
  return apiJson<void>(feedUrl(orgId, feedId), { method: 'DELETE' });
}

export function updateFeedPreferences(
  orgId: string,
  body: UpdateFeedPreferencesBody,
): Promise<ListFeedsResponse> {
  return apiJson<ListFeedsResponse>(`${feedsBase(orgId)}/preferences`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export function fetchFeedCatalog(orgId: string): Promise<FeedCatalogResponse> {
  return apiJson<FeedCatalogResponse>(`${feedsBase(orgId)}/catalog`);
}

export interface FetchFeedEntriesOptions {
  limit?: number;
  cursor?: string;
}

export function fetchFeedEntries(
  orgId: string,
  feedId: string,
  options: FetchFeedEntriesOptions = {},
): Promise<ListFeedEntriesResponse> {
  const params = new URLSearchParams();
  if (options.limit !== undefined) {
    params.set('limit', String(options.limit));
  }
  if (options.cursor !== undefined) {
    params.set('cursor', options.cursor);
  }
  const suffix = params.size > 0 ? `?${params.toString()}` : '';
  return apiJson<ListFeedEntriesResponse>(`${feedEntriesUrl(orgId, feedId)}${suffix}`);
}

export function createFeedEntry(
  orgId: string,
  feedId: string,
  body: CreateFeedEntryBody,
): Promise<FeedEntry> {
  return apiJson<FeedEntry>(feedEntriesUrl(orgId, feedId), {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function markFeedRead(
  orgId: string,
  feedId: string,
  entryId?: string,
): Promise<MarkFeedReadResponse> {
  return apiJson<MarkFeedReadResponse>(`${feedUrl(orgId, feedId)}/read`, {
    method: 'POST',
    body: JSON.stringify(entryId === undefined ? {} : { entryId }),
  });
}

export function uploadFeedAttachment(
  orgId: string,
  entryId: string,
  file: File,
): Promise<FeedAttachment> {
  const body = new FormData();
  body.append('file', file);
  return apiJson<FeedAttachment>(`${feedEntryUrl(orgId, entryId)}/attachments`, {
    method: 'POST',
    body,
  });
}

export function deleteFeedAttachment(
  orgId: string,
  entryId: string,
  attachmentId: string,
): Promise<void> {
  return apiJson<void>(feedAttachmentPath(orgId, entryId, attachmentId), { method: 'DELETE' });
}

export function feedAttachmentUrl(orgId: string, entryId: string, attachmentId: string): string {
  return apiUrl(feedAttachmentPath(orgId, entryId, attachmentId));
}

export async function loadFeedAttachment(
  orgId: string,
  entryId: string,
  attachmentId: string,
  signal?: AbortSignal,
): Promise<Blob> {
  const url = feedAttachmentPath(orgId, entryId, attachmentId);
  const response = await authenticatedFetch(apiUrl(url), { signal });
  if (!response.ok) {
    throw new Error(`failed to load attachment (${response.status})`);
  }
  return response.blob();
}
