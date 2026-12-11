import type { SourceBackupListResponse, SourceBackupSelection } from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { apiJson } from './client';

export type { SourceBackupSelection };

export interface SourceBackupUpdateEntry {
  sourceId: string;
  include: boolean;
}

export interface SourceBackupUpdateBody {
  sources: SourceBackupUpdateEntry[];
}

function backupSourcesPath(orgId: string): string {
  return `/api/orgs/${encodeURIComponent(orgId)}/backup/sources`;
}

export function sourceBackupQueryKey(orgId: string) {
  return ['orgs', orgId, 'backup', 'sources'] as const;
}

export function sourceBackupQuery(orgId: string) {
  return queryOptions({
    queryKey: sourceBackupQueryKey(orgId),
    queryFn: () => apiJson<SourceBackupListResponse>(backupSourcesPath(orgId)),
    enabled: Boolean(orgId),
  });
}

export function updateSourceBackupSelection(
  orgId: string,
  body: SourceBackupUpdateBody,
): Promise<SourceBackupListResponse> {
  return apiJson<SourceBackupListResponse>(backupSourcesPath(orgId), {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}
