import type { Source, SourceHostStatusResponse } from '@harnesys/contracts';
import { apiJson } from './sources-api';

export interface SourcesListResponse {
  sources: Source[];
}

export interface SourceDestinationDefault {
  path: string;
}

export function listSources(orgId: string): Promise<SourcesListResponse> {
  return apiJson(`/api/orgs/${encodeURIComponent(orgId)}/sources`);
}

export function getSourceHostStatus(
  orgId: string,
  sourceId: string,
): Promise<SourceHostStatusResponse> {
  return apiJson(
    `/api/orgs/${encodeURIComponent(orgId)}/sources/${encodeURIComponent(sourceId)}/host-status`,
  );
}

export function getSourceDestinationDefault(
  orgId: string,
  hostId: string,
  name: string,
): Promise<SourceDestinationDefault> {
  return apiJson(
    `/api/orgs/${encodeURIComponent(orgId)}/sources/destination-default?${new URLSearchParams({
      hostId,
      name,
    }).toString()}`,
  );
}
