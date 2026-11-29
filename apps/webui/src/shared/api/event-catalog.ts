import type { EventCatalogListResponse } from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { apiJson } from './client';

export function eventCatalogQueryKey(orgId: string) {
  return ['event-catalog', orgId] as const;
}

export function eventCatalogQuery(orgId: string) {
  return queryOptions({
    queryKey: eventCatalogQueryKey(orgId),
    queryFn: () =>
      apiJson<EventCatalogListResponse>(`/api/orgs/${encodeURIComponent(orgId)}/events`),
    enabled: Boolean(orgId),
  });
}
