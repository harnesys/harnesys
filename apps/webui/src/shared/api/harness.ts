import type { HarnessDriverModelsResponse, HarnessDriversResponse } from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { apiJson } from './client';

export type { HarnessDriverModelsResponse, HarnessDriversResponse };

function harnessBase(orgId: string): string {
  return `/api/orgs/${encodeURIComponent(orgId)}/harness`;
}

export function harnessDriversQueryKey(orgId: string) {
  return ['orgs', orgId, 'harness', 'drivers'] as const;
}

export function listHarnessDrivers(orgId: string): Promise<HarnessDriversResponse> {
  return apiJson<HarnessDriversResponse>(`${harnessBase(orgId)}/drivers`);
}

export function harnessDriversQuery(orgId: string) {
  return queryOptions({
    queryKey: harnessDriversQueryKey(orgId),
    queryFn: () => listHarnessDrivers(orgId),
    enabled: Boolean(orgId),
  });
}

export function harnessDriverModelsQueryKey(orgId: string, driverId: string, refresh?: boolean) {
  return [
    'orgs',
    orgId,
    'harness',
    'drivers',
    driverId,
    'models',
    refresh === true ? 'refresh' : 'default',
  ] as const;
}

export function listHarnessDriverModels(
  orgId: string,
  driverId: string,
  options?: { refresh?: boolean },
): Promise<HarnessDriverModelsResponse> {
  const path = `${harnessBase(orgId)}/drivers/${encodeURIComponent(driverId)}/models`;
  const query = options?.refresh === true ? '?refresh=true' : '';
  return apiJson<HarnessDriverModelsResponse>(`${path}${query}`);
}

export function harnessDriverModelsQuery(
  orgId: string,
  driverId: string,
  options?: { refresh?: boolean },
) {
  const refresh = options?.refresh === true;
  return queryOptions({
    queryKey: harnessDriverModelsQueryKey(orgId, driverId, refresh),
    queryFn: () => listHarnessDriverModels(orgId, driverId, { refresh }),
    enabled: Boolean(orgId && driverId),
  });
}
