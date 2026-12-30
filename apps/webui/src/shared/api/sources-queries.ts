import { queryOptions } from '@tanstack/react-query';
import { appMetaQuery } from './meta';
import { selfNodeCached } from './self-node';
import { getSourceDestinationDefault, getSourceHostStatus, listSources } from './sources-fetchers';

export function sourcesListQueryKey(orgId: string) {
  return ['sources', orgId, 'list'] as const;
}

export function listSourcesQuery(orgId: string) {
  return queryOptions({
    queryKey: sourcesListQueryKey(orgId),
    queryFn: async ({ client }) => {
      if (!selfNodeCached()) {
        await client.fetchQuery(appMetaQuery(orgId));
      }
      return listSources(orgId);
    },
    enabled: Boolean(orgId),
    staleTime: 5 * 60_000,
  });
}

export function sourceHostStatusQueryKey(orgId: string, sourceId: string) {
  return ['sources', orgId, sourceId, 'host-status'] as const;
}

export function sourceHostStatusQuery(orgId: string, sourceId: string) {
  return queryOptions({
    queryKey: sourceHostStatusQueryKey(orgId, sourceId),
    queryFn: () => getSourceHostStatus(orgId, sourceId),
    enabled: Boolean(orgId && sourceId),
  });
}

export function sourceDestinationDefaultQueryKey(orgId: string, hostId: string, name: string) {
  return ['sources', orgId, 'destination-default', hostId, name] as const;
}

export function sourceDestinationDefaultQuery(orgId: string, hostId: string, name: string) {
  const trimmed = name.trim();
  return queryOptions({
    queryKey: sourceDestinationDefaultQueryKey(orgId, hostId, trimmed),
    queryFn: () => getSourceDestinationDefault(orgId, hostId, trimmed),
    enabled: Boolean(orgId) && Boolean(hostId) && trimmed.length > 0,
    staleTime: 30_000,
  });
}
