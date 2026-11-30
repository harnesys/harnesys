import { useQueries, useQuery } from '@tanstack/react-query';
import { type AddonSourceKind, orgAddonSourceKindsQuery } from '@/shared/api/addon-sources';
import { orgAddonsQuery } from '@/shared/api/addons';

export interface AddonSourceTab {
  addonId: string;
  kind: AddonSourceKind;
  value: string;
}

export function useAddonSourceTabs(orgId: string | null): AddonSourceTab[] {
  const { data: addons } = useQuery(orgAddonsQuery(orgId ?? ''));
  const enabledAddonIds = (addons?.items ?? [])
    .filter((addon) => addon.enabled)
    .map((addon) => addon.addonId)
    .sort((a, b) => a.localeCompare(b));
  return useQueries({
    queries: enabledAddonIds.map((addonId) => orgAddonSourceKindsQuery(orgId ?? '', addonId)),
    combine: (results) =>
      enabledAddonIds.flatMap((addonId, index) => {
        const kinds = results[index]?.data?.kinds ?? [];
        return [...kinds]
          .sort((a, b) => a.id.localeCompare(b.id))
          .map((kind): AddonSourceTab => ({ addonId, kind, value: `addon:${addonId}:${kind.id}` }));
      }),
  });
}

export function resolveTabs(
  activeTab: string,
  sshSelected: boolean,
  sourceTabs: readonly AddonSourceTab[],
) {
  const effectiveTab = sshSelected && activeTab === 'git' ? 'folder' : activeTab;
  const staticTabActive = effectiveTab === 'folder' || effectiveTab === 'git';
  const selectedSourceTab = staticTabActive
    ? null
    : (sourceTabs.find((tab) => tab.value === effectiveTab) ?? null);
  return {
    tabsValue: staticTabActive || selectedSourceTab ? effectiveTab : 'folder',
    selectedSourceTab,
    isGit: effectiveTab === 'git',
  };
}
