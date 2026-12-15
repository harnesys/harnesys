import { useQuery } from '@tanstack/react-query';
import { createProxyPreview } from '@/shared/api/previews';

export function previewProxyQueryKey(orgId: string | null, port: number | null) {
  return ['preview-proxy', orgId, port] as const;
}

export function usePreviewProxy(orgId: string | null, port: number | null) {
  return useQuery({
    queryKey: previewProxyQueryKey(orgId, port),
    queryFn: () => {
      if (!orgId || port === null) {
        throw new Error('Preview organization and port are required');
      }
      return createProxyPreview(orgId, { port });
    },
    enabled: Boolean(orgId && port !== null),
    retry: 0,
    staleTime: 30_000,
  });
}
