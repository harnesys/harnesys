import { useQuery } from '@tanstack/react-query';
import { type AddonViewerView, addonViewersQuery } from '@/shared/api/addon-viewers';

function extensionOf(path: string): string {
  const dot = path.lastIndexOf('.');
  return dot === -1 ? '' : path.slice(dot).toLowerCase();
}

export interface AddonViewerState {
  viewer: AddonViewerView | undefined;
  isPending: boolean;
}

export function useAddonViewerState(
  orgId: string | null | undefined,
  path: string,
): AddonViewerState {
  const extension = extensionOf(path);
  const enabled = Boolean(orgId) && extension !== '';
  const viewersQuery = useQuery({
    ...addonViewersQuery(orgId ?? ''),
    enabled,
  });
  if (!enabled) {
    return { viewer: undefined, isPending: false };
  }
  return {
    viewer: viewersQuery.data?.viewers.find((entry) => entry.extensions.includes(extension)),
    isPending: viewersQuery.isPending,
  };
}

export function useAddonViewer(
  orgId: string | null | undefined,
  path: string,
): AddonViewerView | undefined {
  return useAddonViewerState(orgId, path).viewer;
}
