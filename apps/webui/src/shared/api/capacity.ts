import type { CapacityMatrixResponse } from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { apiJson } from './client';

export function capacityMatrixQueryKey(orgId: string) {
  return ['orgs', orgId, 'capacity'] as const;
}

export function getCapacityMatrix(orgId: string): Promise<CapacityMatrixResponse> {
  return apiJson<CapacityMatrixResponse>(`/api/orgs/${encodeURIComponent(orgId)}/capacity`);
}

export function capacityMatrixQuery(orgId: string) {
  return queryOptions({
    queryKey: capacityMatrixQueryKey(orgId),
    queryFn: () => getCapacityMatrix(orgId),
    enabled: Boolean(orgId),
    refetchOnWindowFocus: false,
  });
}
