import type { TriggerFireListResponse } from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { addonBase, orgAddonDetailQueryKey } from './addons';
import { apiJson } from './client';

export const TRIGGER_FIRES_LIMIT = 10;

export function orgAddonTriggerFiresQueryKey(orgId: string, addonId: string, instanceId: string) {
  return [...orgAddonDetailQueryKey(orgId, addonId), 'triggers', instanceId, 'fires'] as const;
}

export function orgAddonTriggerFiresQuery(
  orgId: string,
  addonId: string,
  instanceId: string,
  limit: number = TRIGGER_FIRES_LIMIT,
) {
  return queryOptions({
    queryKey: [...orgAddonTriggerFiresQueryKey(orgId, addonId, instanceId), limit] as const,
    queryFn: () =>
      apiJson<TriggerFireListResponse>(
        `${addonBase(orgId, addonId)}/triggers/${encodeURIComponent(instanceId)}/fires?limit=${limit}`,
      ),
    enabled: Boolean(orgId) && Boolean(addonId) && Boolean(instanceId),
  });
}
