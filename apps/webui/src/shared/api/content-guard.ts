import type {
  ClearGuardFindingsResponse,
  ContentGuardStatus,
  GuardFindingsQuery,
  GuardInspection,
  GuardScanBody,
  ListGuardFindingsResponse,
  ListGuardReleasesResponse,
  ReleaseGuardFindingResponse,
  RevokeGuardReleaseResponse,
  UpdateContentGuardBody,
} from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { apiJson } from './client';

function base(orgId: string): string {
  return `/api/orgs/${encodeURIComponent(orgId)}/content-guard`;
}

export function getContentGuardStatus(orgId: string): Promise<ContentGuardStatus> {
  return apiJson<ContentGuardStatus>(base(orgId));
}

export function saveContentGuardPolicy(
  orgId: string,
  body: UpdateContentGuardBody,
): Promise<ContentGuardStatus> {
  return apiJson<ContentGuardStatus>(base(orgId), {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export function scanContentGuard(orgId: string, body: GuardScanBody): Promise<GuardInspection> {
  return apiJson<GuardInspection>(`${base(orgId)}/scan`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function trustGuardPath(orgId: string, path: string): Promise<ContentGuardStatus> {
  return apiJson<ContentGuardStatus>(`${base(orgId)}/trusted-paths`, {
    method: 'POST',
    body: JSON.stringify({ path }),
  });
}

export function contentGuardStatusQueryKey(orgId: string) {
  return ['content-guard', orgId] as const;
}

export function contentGuardStatusQuery(orgId: string) {
  return queryOptions({
    queryKey: contentGuardStatusQueryKey(orgId),
    queryFn: () => getContentGuardStatus(orgId),
    staleTime: 15000,
    enabled: Boolean(orgId),
  });
}

export type GuardFindingsFilter = Pick<GuardFindingsQuery, 'seam' | 'action' | 'label'> & {
  limit?: number;
};

function findingsSearch(filter: GuardFindingsFilter): string {
  const params = new URLSearchParams();
  if (filter.seam !== undefined) {
    params.set('seam', filter.seam);
  }
  if (filter.action !== undefined) {
    params.set('action', filter.action);
  }
  if (filter.label !== undefined) {
    params.set('label', filter.label);
  }
  if (filter.limit !== undefined) {
    params.set('limit', String(filter.limit));
  }
  const query = params.toString();
  return query === '' ? '' : `?${query}`;
}

export function listGuardFindings(
  orgId: string,
  filter: GuardFindingsFilter,
): Promise<ListGuardFindingsResponse> {
  return apiJson<ListGuardFindingsResponse>(`${base(orgId)}/findings${findingsSearch(filter)}`);
}

export function clearGuardFindings(orgId: string): Promise<ClearGuardFindingsResponse> {
  return apiJson<ClearGuardFindingsResponse>(`${base(orgId)}/findings`, { method: 'DELETE' });
}

export function releaseGuardFinding(
  orgId: string,
  findingId: string,
): Promise<ReleaseGuardFindingResponse> {
  return apiJson<ReleaseGuardFindingResponse>(
    `${base(orgId)}/findings/${encodeURIComponent(findingId)}/release`,
    { method: 'POST' },
  );
}

export function revokeGuardFinding(
  orgId: string,
  findingId: string,
): Promise<ReleaseGuardFindingResponse> {
  return apiJson<ReleaseGuardFindingResponse>(
    `${base(orgId)}/findings/${encodeURIComponent(findingId)}/release`,
    { method: 'DELETE' },
  );
}

export function guardFindingsQueryKey(orgId: string, filter: GuardFindingsFilter) {
  return ['content-guard', orgId, 'findings', filter] as const;
}

export function guardFindingsQuery(orgId: string, filter: GuardFindingsFilter) {
  return queryOptions({
    queryKey: guardFindingsQueryKey(orgId, filter),
    queryFn: () => listGuardFindings(orgId, filter),
    staleTime: 15000,
    enabled: Boolean(orgId),
  });
}

export function listGuardReleases(orgId: string): Promise<ListGuardReleasesResponse> {
  return apiJson<ListGuardReleasesResponse>(`${base(orgId)}/releases`);
}

export function revokeGuardRelease(
  orgId: string,
  contentHash: string,
): Promise<RevokeGuardReleaseResponse> {
  return apiJson<RevokeGuardReleaseResponse>(
    `${base(orgId)}/releases/${encodeURIComponent(contentHash)}`,
    { method: 'DELETE' },
  );
}

export function guardReleasesQueryKey(orgId: string) {
  return ['content-guard', orgId, 'releases'] as const;
}

export function guardReleasesQuery(orgId: string) {
  return queryOptions({
    queryKey: guardReleasesQueryKey(orgId),
    queryFn: () => listGuardReleases(orgId),
    staleTime: 15000,
    enabled: Boolean(orgId),
  });
}
