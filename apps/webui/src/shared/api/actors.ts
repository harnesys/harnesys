import type { ActorKind, ActorPublic, ActorStatus, ListActorsResponse } from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { apiJson } from './client';

export type { ActorKind, ActorPublic, ActorStatus };

export interface ListActorsInput {
  query?: string;
  kind?: ActorKind;
  status?: ActorStatus;
  includeDeparted?: boolean;
  includeDelegates?: boolean;
  limit?: number;
}

function actorsBase(orgId: string) {
  return `/api/orgs/${encodeURIComponent(orgId)}/actors`;
}

export function fetchOrgActors(orgId: string, input: ListActorsInput = {}) {
  const params = new URLSearchParams({
    includeDeparted: String(input.includeDeparted ?? true),
    includeDelegates: String(input.includeDelegates ?? false),
    limit: String(input.limit ?? 200),
  });
  if (input.query) {
    params.set('query', input.query);
  }
  if (input.kind) {
    params.set('kind', input.kind);
  }
  if (input.status) {
    params.set('status', input.status);
  }
  return apiJson<ListActorsResponse>(`${actorsBase(orgId)}?${params.toString()}`);
}

export function fetchMyActor(orgId: string) {
  return apiJson<ActorPublic>(`${actorsBase(orgId)}/me`);
}

export function orgActorsQueryKey(orgId: string) {
  return ['orgs', orgId, 'actors'] as const;
}

export function orgActorsQuery(orgId: string) {
  return queryOptions({
    queryKey: orgActorsQueryKey(orgId),
    queryFn: () => fetchOrgActors(orgId),
    enabled: Boolean(orgId),
  });
}

export function myActorQueryKey(orgId: string) {
  return ['orgs', orgId, 'actors', 'me'] as const;
}

export function myActorQuery(orgId: string) {
  return queryOptions({
    queryKey: myActorQueryKey(orgId),
    queryFn: () => fetchMyActor(orgId),
    enabled: Boolean(orgId),
    staleTime: 5 * 60_000,
  });
}
