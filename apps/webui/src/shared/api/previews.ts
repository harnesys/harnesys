import type {
  PreviewListeningPort,
  PreviewSessionKind,
  PreviewSessionView,
} from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { apiJson } from './client';

export type { PreviewListeningPort, PreviewSessionKind, PreviewSessionView };

export function previewsQueryKey(orgId: string): readonly ['previews', string] {
  return ['previews', orgId] as const;
}

export function previewsQuery(orgId: string) {
  return queryOptions({
    queryKey: previewsQueryKey(orgId),
    queryFn: () => listPreviews(orgId),
    enabled: Boolean(orgId),
    staleTime: 30_000,
  });
}

export async function listPreviews(orgId: string): Promise<PreviewSessionView[]> {
  const data = await apiJson<{ sessions: PreviewSessionView[] }>(
    `/api/orgs/${encodeURIComponent(orgId)}/previews`,
  );
  return data.sessions;
}

export function previewPortsQueryKey(orgId: string): readonly ['preview-ports', string] {
  return ['preview-ports', orgId] as const;
}

export function previewPortsQuery(orgId: string | null) {
  return queryOptions({
    queryKey: previewPortsQueryKey(orgId ?? ''),
    queryFn: () => {
      if (!orgId) {
        throw new Error('Preview organization is required');
      }
      return listPreviewPorts(orgId);
    },
    enabled: Boolean(orgId),
    staleTime: 5_000,
    retry: 0,
  });
}

export async function listPreviewPorts(orgId: string): Promise<PreviewListeningPort[]> {
  const data = await apiJson<{ ports: PreviewListeningPort[] }>(
    `/api/orgs/${encodeURIComponent(orgId)}/previews/ports`,
  );
  return data.ports;
}

export function createStaticPreview(
  orgId: string,
  input: { sourceId: string; path: string; worktreeId?: string },
): Promise<PreviewSessionView> {
  const body = input.worktreeId
    ? { sourceId: input.sourceId, path: input.path, worktreeId: input.worktreeId }
    : { sourceId: input.sourceId, path: input.path };
  return apiJson<PreviewSessionView>(`/api/orgs/${encodeURIComponent(orgId)}/previews/static`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function createProxyPreview(
  orgId: string,
  input: { port: number },
): Promise<PreviewSessionView> {
  return apiJson<PreviewSessionView>(`/api/orgs/${encodeURIComponent(orgId)}/previews/proxy`, {
    method: 'POST',
    body: JSON.stringify({ port: input.port }),
  });
}

export function createExternalPreview(
  orgId: string,
  input: { url: string },
): Promise<PreviewSessionView> {
  return apiJson<PreviewSessionView>(`/api/orgs/${encodeURIComponent(orgId)}/previews/external`, {
    method: 'POST',
    body: JSON.stringify({ url: input.url }),
  });
}

export async function deletePreview(orgId: string, id: string): Promise<void> {
  await apiJson<{ ok: true }>(
    `/api/orgs/${encodeURIComponent(orgId)}/previews/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}
