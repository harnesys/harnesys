import type {
  HostView,
  Source,
  SourceCapabilities,
  SourceDistribution,
  SourceDistributionKind,
  SourceHostStatus,
  SourceHostStatusResponse,
  SourceVcs,
} from '@harnesys/contracts';
import { apiJson } from './sources-api';

export {
  getSourceDestinationDefault,
  getSourceHostStatus,
  listSources,
  type SourceDestinationDefault,
  type SourcesListResponse,
} from './sources-fetchers';
export {
  listSourcesQuery,
  sourceDestinationDefaultQuery,
  sourceDestinationDefaultQueryKey,
  sourceHostStatusQuery,
  sourceHostStatusQueryKey,
  sourcesListQueryKey,
} from './sources-queries';
export type {
  HostView,
  Source,
  SourceCapabilities,
  SourceDistribution,
  SourceDistributionKind,
  SourceHostStatus,
  SourceHostStatusResponse,
  SourceVcs,
};

export interface AttachLocalFolderInput {
  absolutePath: string;
  name?: string;
  hostId?: string;
  uiVisibility?: 'org' | 'host';
  operationId?: string;
}

export interface AttachGitInput {
  url?: string;
  name?: string;
  hostId?: string;
  uiVisibility?: 'org' | 'host';
  branch?: string;
  credRef?: string;
  accountId?: string;
  repo?: string;
  destinationPath?: string;
  operationId?: string;
}

export interface DetachSourceInput {
  deleteFiles?: boolean;
  confirmedPaths?: string[];
}

export interface RelocateSourceInput {
  mode: 'move' | 'adopt';
  destinationPath: string;
  hostId: string;
  confirmAdopt?: boolean;
}

export interface PrepareGitSourceResponse {
  sourceId: string;
  hostId: string;
  operationId: string;
  state: 'absent' | 'materializing' | 'ready' | 'failed';
  worktreeId: string | null;
  path: string;
}

export function prepareGitSource(
  orgId: string,
  sourceId: string,
  hostId: string,
  destinationPath?: string,
  operationId?: string,
): Promise<PrepareGitSourceResponse> {
  return apiJson(
    `/api/orgs/${encodeURIComponent(orgId)}/sources/${encodeURIComponent(sourceId)}/prepare`,
    {
      method: 'POST',
      body: JSON.stringify({
        hostId,
        ...(destinationPath ? { destinationPath } : {}),
        ...(operationId ? { operationId } : {}),
      }),
    },
  );
}

export function attachLocalFolder(orgId: string, input: AttachLocalFolderInput): Promise<Source> {
  return apiJson(`/api/orgs/${encodeURIComponent(orgId)}/sources`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function attachGit(orgId: string, input: AttachGitInput): Promise<Source> {
  return apiJson(`/api/orgs/${encodeURIComponent(orgId)}/sources/git`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export interface AttachSshSourceInput {
  connectionId: string;
  remotePath: string;
  name?: string;
  uiVisibility?: 'org' | 'host';
}

export function attachSshSource(orgId: string, input: AttachSshSourceInput): Promise<Source> {
  return apiJson(`/api/orgs/${encodeURIComponent(orgId)}/sources/attach-ssh`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function refreshGitSource(
  orgId: string,
  sourceId: string,
  hostId: string,
  worktreeId?: string,
): Promise<Source> {
  return apiJson(
    `/api/orgs/${encodeURIComponent(orgId)}/sources/${encodeURIComponent(sourceId)}/git/refresh`,
    {
      method: 'POST',
      body: JSON.stringify({ hostId, ...(worktreeId ? { worktreeId } : {}) }),
    },
  );
}

export function switchGitBranch(
  orgId: string,
  sourceId: string,
  branch: string,
  hostId: string,
  worktreeId: string,
): Promise<Source> {
  return apiJson(
    `/api/orgs/${encodeURIComponent(orgId)}/sources/${encodeURIComponent(sourceId)}/git/branch`,
    {
      method: 'POST',
      body: JSON.stringify({ branch, hostId, worktreeId }),
    },
  );
}

export function deleteGitBranch(
  orgId: string,
  sourceId: string,
  branch: string,
  hostId: string,
): Promise<Source> {
  return apiJson(
    `/api/orgs/${encodeURIComponent(orgId)}/sources/${encodeURIComponent(sourceId)}/git/branch/delete`,
    {
      method: 'POST',
      body: JSON.stringify({ branch, hostId }),
    },
  );
}

export interface GitBranchesResponse {
  branches: string[];
  activeBranch: string;
}

export function listGitBranches(
  orgId: string,
  sourceId: string,
  hostId: string,
): Promise<GitBranchesResponse> {
  const q = new URLSearchParams({ hostId });
  return apiJson(
    `/api/orgs/${encodeURIComponent(orgId)}/sources/${encodeURIComponent(sourceId)}/git/branches?${q.toString()}`,
  );
}

export function detachSource(
  orgId: string,
  sourceId: string,
  input: DetachSourceInput = {},
): Promise<void> {
  return apiJson(`/api/orgs/${encodeURIComponent(orgId)}/sources/${encodeURIComponent(sourceId)}`, {
    method: 'DELETE',
    body: JSON.stringify(input),
  });
}

export function relocateSource(
  orgId: string,
  sourceId: string,
  input: RelocateSourceInput,
): Promise<Source> {
  return apiJson(
    `/api/orgs/${encodeURIComponent(orgId)}/sources/${encodeURIComponent(sourceId)}/relocate`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function setSourceVisibility(
  orgId: string,
  sourceId: string,
  uiVisibility: 'org' | 'host',
): Promise<Source> {
  return apiJson(
    `/api/orgs/${encodeURIComponent(orgId)}/sources/${encodeURIComponent(sourceId)}/visibility`,
    {
      method: 'PATCH',
      body: JSON.stringify({ uiVisibility }),
    },
  );
}

export function setDefaultSource(orgId: string, sourceId: string): Promise<Source> {
  return apiJson(
    `/api/orgs/${encodeURIComponent(orgId)}/sources/${encodeURIComponent(sourceId)}/default`,
    {
      method: 'PATCH',
    },
  );
}

export function renameSource(orgId: string, sourceId: string, name: string): Promise<Source> {
  return apiJson(`/api/orgs/${encodeURIComponent(orgId)}/sources/${encodeURIComponent(sourceId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  });
}

export interface EnsureWorkspaceResponse {
  ensured: boolean;
}

export function ensureWorkspace(orgId: string): Promise<EnsureWorkspaceResponse> {
  return apiJson(`/api/orgs/${encodeURIComponent(orgId)}/workspace/ensure`, {
    method: 'POST',
  });
}

export function updateSourceAvailability(
  orgId: string,
  sourceId: string,
  hostIds: string[],
): Promise<unknown> {
  return apiJson(
    `/api/orgs/${encodeURIComponent(orgId)}/sources/${encodeURIComponent(sourceId)}/availability`,
    {
      method: 'PATCH',
      body: JSON.stringify({ hostIds }),
    },
  );
}

export function sourceHasGitVcs(source: { vcs: SourceVcs | null }): boolean {
  return source.vcs !== null;
}

export function sourceBoundHostId(source: Source): string | null {
  return source.distribution.kind === 'host-bound' ? source.distribution.hostId : null;
}

export function sourceDisplayPath(source: Source): string {
  return source.path ?? 'Unavailable';
}
