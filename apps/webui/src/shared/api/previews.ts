import type { PreviewSessionKind, PreviewSessionView } from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { apiJson } from './client';

export type { PreviewSessionKind, PreviewSessionView };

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

export async function deletePreview(orgId: string, id: string): Promise<void> {
  await apiJson<{ ok: true }>(
    `/api/orgs/${encodeURIComponent(orgId)}/previews/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}
