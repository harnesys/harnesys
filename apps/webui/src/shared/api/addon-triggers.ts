import type { TriggerInstanceView } from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { addonBase, orgAddonDetailQueryKey } from './addons.ts';
import { apiJson } from './client.ts';

export function orgAddonTriggersQuery(orgId: string, addonId: string, archived = false) {
  return queryOptions({
    queryKey: [
      ...orgAddonDetailQueryKey(orgId, addonId),
      'triggers',
      ...(archived ? ['archived'] : []),
    ] as const,
    queryFn: () =>
      apiJson<{ items: TriggerInstanceView[] }>(
        `${addonBase(orgId, addonId)}/triggers${archived ? '?archived=1' : ''}`,
      ),
    enabled: Boolean(orgId) && Boolean(addonId),
  });
}

export function archiveOrgAddonTrigger(
  orgId: string,
  addonId: string,
  instanceId: string,
): Promise<void> {
  return apiJson<void>(
    `${addonBase(orgId, addonId)}/triggers/${encodeURIComponent(instanceId)}/archive`,
    { method: 'POST' },
  );
}

export function restoreOrgAddonTrigger(
  orgId: string,
  addonId: string,
  instanceId: string,
): Promise<void> {
  return apiJson<void>(
    `${addonBase(orgId, addonId)}/triggers/${encodeURIComponent(instanceId)}/restore`,
    { method: 'POST' },
  );
}
