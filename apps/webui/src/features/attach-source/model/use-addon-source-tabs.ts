import { useQueries, useQuery } from '@tanstack/react-query';
import { type AddonSourceKind, orgAddonSourceKindsQuery } from '@/shared/api/addon-sources';
import { orgAddonsQuery } from '@/shared/api/addons';

export interface AddonSourceKindOption {
  addonId: string;
  addonTitle: string;
  kind: AddonSourceKind;
}

export interface AddonSourceKinds {
  cloud: AddonSourceKindOption[];
  git: AddonSourceKindOption[];
}

export function useAddonSourceKinds(orgId: string): AddonSourceKinds {
  const { data: addons } = useQuery(orgAddonsQuery(orgId));
  const enabledAddons = (addons?.items ?? [])
    .filter((addon) => addon.enabled)
    .sort((a, b) => a.addonId.localeCompare(b.addonId));
  return useQueries({
    queries: enabledAddons.map((addon) => orgAddonSourceKindsQuery(orgId, addon.addonId)),
    combine: (results) => {
      const cloud: AddonSourceKindOption[] = [];
      const git: AddonSourceKindOption[] = [];
      enabledAddons.forEach((addon, index) => {
        const kinds = [...(results[index]?.data?.kinds ?? [])].sort((a, b) =>
          a.id.localeCompare(b.id),
        );
        for (const kind of kinds) {
          const option = { addonId: addon.addonId, addonTitle: addon.title, kind };
          if (kind.mount === 'git') {
            git.push(option);
          } else {
            cloud.push(option);
          }
        }
      });
      return { cloud, git };
    },
  });
}
