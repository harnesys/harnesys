import type {
  GitCommitDetail,
  GitCommitSummary,
  GitDiffResponse,
  GitFileStatusResponse,
  GitHeadCommit,
  GitMachineInfo,
  GitOrgFileStatus,
  GitSourceSummary,
  GitStatusResponse,
} from '@harnesys/studio-shared';
import type { QueryClient } from '@tanstack/react-query';
import { getActiveOrgId } from './active-org';
import { ApiError, apiJson } from './client';
import { sourceFilesTreeQueryKey } from './files';
import { selfNodeCached } from './fleet';
import { projectQueryKey } from './project-base';
import { repositoryWorktreesQueryKey } from './repository-worktrees';
import { getSourceHostStatus, refreshGitSource } from './sources';

export function orgSourceGitPath(sourceId: string, suffix: string): string {
  const orgId = getActiveOrgId();
  if (!orgId) {
    throw new ApiError(400, 'No active org');
  }
  return `/api/orgs/${encodeURIComponent(orgId)}/sources/${encodeURIComponent(sourceId)}/git/${suffix}`;
}

export interface GitCheckoutScope {
  hostId: string;
  worktreeId: string;
}
export async function resolveGitLocation(
  sourceId: string,
  scope?: GitCheckoutScope,
): Promise<GitCheckoutScope> {
  const orgId = getActiveOrgId();
  if (!orgId) {
    throw new ApiError(400, 'No active org');
  }
  if (scope) {
    return scope;
  }
  const hostId = selfNodeCached();
  if (!hostId) {
    throw new ApiError(400, 'Host id is required');
  }
  const status = await getSourceHostStatus(orgId, sourceId);
  const row = status.statuses.find((item) => item.hostId === hostId);
  if (!row?.defaultWorktreeId) {
    throw new ApiError(400, 'Prepare this source on the node before git operations');
  }
  return { hostId, worktreeId: row.defaultWorktreeId };
}

export async function getGitStatus(
  projectId: string,
  scope?: GitCheckoutScope,
): Promise<GitStatusResponse> {
  const location = await resolveGitLocation(projectId, scope);
  const q = new URLSearchParams({ hostId: location.hostId, worktreeId: location.worktreeId });
  return apiJson(orgSourceGitPath(projectId, `status?${q.toString()}`));
}

export function initGit(projectId: string): Promise<{ ok: true }> {
  const hostId = selfNodeCached();
  const orgId = getActiveOrgId();
  if (!hostId || !orgId) {
    return Promise.reject(new ApiError(400, 'No active host or org'));
  }
  return apiJson(
    `/api/orgs/${encodeURIComponent(orgId)}/sources/${encodeURIComponent(projectId)}/git/init`,
    { method: 'POST', body: JSON.stringify({ hostId }) },
  );
}

export async function getGitFileStatus(
  projectId: string,
  scope?: GitCheckoutScope,
): Promise<GitFileStatusResponse> {
  const location = await resolveGitLocation(projectId, scope);
  const q = new URLSearchParams({ hostId: location.hostId, worktreeId: location.worktreeId });
  return apiJson(orgSourceGitPath(projectId, `file-status?${q.toString()}`));
}

export function getCheckoutGitStatus(
  sourceId: string,
  checkout: { hostId: string; worktreeId: string },
): Promise<GitStatusResponse> {
  const q = new URLSearchParams(checkout);
  return apiJson(orgSourceGitPath(sourceId, `status?${q.toString()}`));
}

export function getCheckoutGitFileStatus(
  sourceId: string,
  checkout: { hostId: string; worktreeId: string },
): Promise<GitFileStatusResponse> {
  const q = new URLSearchParams(checkout);
  return apiJson(orgSourceGitPath(sourceId, `file-status?${q.toString()}`));
}

export const checkoutGitStatusQueryKey = (sourceId: string, worktreeId: string) =>
  ['sources', sourceId, 'git', 'status', worktreeId] as const;
export const checkoutGitFileStatusQueryKey = (sourceId: string, worktreeId: string) =>
  ['sources', sourceId, 'git', 'file-status', worktreeId] as const;
export function invalidateGitQueries(
  qc: QueryClient,
  sourceId: string,
  options?: { tree?: boolean },
): void {
  const orgId = getActiveOrgId();
  for (const view of ['diff', 'log', 'show', 'status', 'file-status'] as const) {
    void qc.invalidateQueries({ queryKey: ['sources', sourceId, 'git', view], exact: false });
  }
  if (options?.tree !== false) {
    void qc.invalidateQueries({ queryKey: sourceFilesTreeQueryKey(sourceId), exact: false });
    void qc.invalidateQueries({ queryKey: ['sources', sourceId, 'worktrees'] });
  }
  void qc.invalidateQueries({ queryKey: ['source-file-content', sourceId] });
  void qc.invalidateQueries({ queryKey: projectQueryKey });
  void qc.invalidateQueries({ queryKey: ['git-branches'] });
  if (orgId) {
    void qc.invalidateQueries({ queryKey: repositoryWorktreesQueryKey(orgId, sourceId) });
  }
}

export async function mergeGitBranch(
  projectId: string,
  branch: string,
  scope?: GitCheckoutScope,
): Promise<{ ok: true }> {
  const location = await resolveGitLocation(projectId, scope);
  return apiJson(orgSourceGitPath(projectId, 'merge'), {
    method: 'POST',
    body: JSON.stringify({ branch, ...location }),
  });
}

export async function createGitBranch(
  projectId: string,
  input: {
    name: string;
    from?: string;
  },
  scope?: GitCheckoutScope,
): Promise<{ ok: true }> {
  const location = await resolveGitLocation(projectId, scope);
  return apiJson(orgSourceGitPath(projectId, 'branches'), {
    method: 'POST',
    body: JSON.stringify({ ...input, ...location }),
  });
}

export async function commitGit(
  projectId: string,
  message: string,
  paths: string[] = [],
  amend = false,
  scope?: GitCheckoutScope,
): Promise<{ ok: true }> {
  const location = await resolveGitLocation(projectId, scope);
  return apiJson(orgSourceGitPath(projectId, 'commit'), {
    method: 'POST',
    body: JSON.stringify({ message, paths, ...location, ...(amend ? { amend: true } : {}) }),
  });
}

export function getGitMachineInfo(orgId: string): Promise<GitMachineInfo> {
  return apiJson(`/api/orgs/${encodeURIComponent(orgId)}/git/machine`);
}

export function putGitMachineIdentity(
  orgId: string,
  body: { userName: string; userEmail: string },
): Promise<GitMachineInfo> {
  return apiJson(`/api/orgs/${encodeURIComponent(orgId)}/git/machine`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export async function pushGit(projectId: string, scope?: GitCheckoutScope): Promise<{ ok: true }> {
  const location = await resolveGitLocation(projectId, scope);
  return apiJson(orgSourceGitPath(projectId, 'push'), {
    method: 'POST',
    body: JSON.stringify(location),
  });
}

export async function pullGit(projectId: string, scope?: GitCheckoutScope): Promise<{ ok: true }> {
  const orgId = getActiveOrgId();
  if (!orgId) {
    throw new ApiError(400, 'No active org');
  }
  const location = await resolveGitLocation(projectId, scope);
  await refreshGitSource(orgId, projectId, location.hostId, location.worktreeId);
  return { ok: true };
}

export async function stageGit(
  projectId: string,
  paths: string[] = [],
  scope?: GitCheckoutScope,
): Promise<{ ok: true }> {
  const location = await resolveGitLocation(projectId, scope);
  return apiJson(orgSourceGitPath(projectId, 'add'), {
    method: 'POST',
    body: JSON.stringify({ paths, ...location }),
  });
}

export async function unstageGit(
  projectId: string,
  paths: string[] = [],
  scope?: GitCheckoutScope,
): Promise<{ ok: true }> {
  const location = await resolveGitLocation(projectId, scope);
  return apiJson(orgSourceGitPath(projectId, 'unstage'), {
    method: 'POST',
    body: JSON.stringify({ paths, ...location }),
  });
}

export async function discardGit(
  projectId: string,
  paths: string[] = [],
  untrackedPaths: string[] = [],
  scope?: GitCheckoutScope,
): Promise<{ ok: true }> {
  const location = await resolveGitLocation(projectId, scope);
  return apiJson(orgSourceGitPath(projectId, 'discard'), {
    method: 'POST',
    body: JSON.stringify({ paths, untrackedPaths, ...location }),
  });
}

export async function fetchGit(projectId: string, scope?: GitCheckoutScope): Promise<{ ok: true }> {
  const location = await resolveGitLocation(projectId, scope);
  return apiJson(orgSourceGitPath(projectId, 'fetch'), {
    method: 'POST',
    body: JSON.stringify(location),
  });
}

export async function revertGit(
  projectId: string,
  sha: string,
  scope?: GitCheckoutScope,
): Promise<{ ok: true }> {
  const location = await resolveGitLocation(projectId, scope);
  return apiJson(orgSourceGitPath(projectId, 'revert'), {
    method: 'POST',
    body: JSON.stringify({ sha, ...location }),
  });
}

export async function getGitLog(
  projectId: string,
  limit = 50,
  scope?: GitCheckoutScope,
): Promise<{ commits: GitCommitSummary[] }> {
  const location = await resolveGitLocation(projectId, scope);
  const q = new URLSearchParams({ ...location, limit: String(limit) });
  return apiJson(orgSourceGitPath(projectId, `log?${q.toString()}`));
}

export async function getGitShow(
  projectId: string,
  sha: string,
  scope?: GitCheckoutScope,
): Promise<GitCommitDetail> {
  const location = await resolveGitLocation(projectId, scope);
  const q = new URLSearchParams({ ...location, sha });
  return apiJson(orgSourceGitPath(projectId, `show?${q.toString()}`));
}

export async function getGitHeadMessage(
  projectId: string,
  scope?: GitCheckoutScope,
): Promise<GitHeadCommit | null> {
  const location = await resolveGitLocation(projectId, scope);
  const q = new URLSearchParams({ hostId: location.hostId, worktreeId: location.worktreeId });
  return apiJson(orgSourceGitPath(projectId, `head-message?${q.toString()}`));
}

export async function getGitDiff(
  projectId: string,
  filePath: string,
  scope?: GitCheckoutScope,
): Promise<GitDiffResponse> {
  const location = await resolveGitLocation(projectId, scope);
  const q = new URLSearchParams({ ...location, path: filePath });
  return apiJson(orgSourceGitPath(projectId, `diff?${q.toString()}`));
}

export function getOrgGitSummary(orgId: string): Promise<GitSourceSummary[]> {
  return apiJson(`/api/orgs/${encodeURIComponent(orgId)}/git/summary`);
}

export function getOrgGitFileStatus(orgId: string): Promise<GitOrgFileStatus[]> {
  return apiJson(`/api/orgs/${encodeURIComponent(orgId)}/git/file-status`);
}

export { watchGitFileStatus, watchGitSummary } from './git-watch';

export const gitStatusQueryKey = (projectId: string) =>
  ['sources', projectId, 'git', 'status'] as const;
export const gitOrgSummaryQueryKey = (orgId: string) => ['orgs', orgId, 'git', 'summary'] as const;
export const gitOrgFileStatusQueryKey = (orgId: string) =>
  ['orgs', orgId, 'git', 'file-status'] as const;
export const gitMachineInfoQueryKey = (orgId: string) => ['orgs', orgId, 'git', 'machine'] as const;
export const gitFileStatusQueryKey = (projectId: string) =>
  ['sources', projectId, 'git', 'file-status'] as const;
export const gitDiffQueryKey = (projectId: string, filePath: string, worktreeId?: string) =>
  ['sources', projectId, 'git', 'diff', ...(worktreeId ? [worktreeId] : []), filePath] as const;
export const gitLogQueryKey = (projectId: string, limit = 50, worktreeId?: string) =>
  ['sources', projectId, 'git', 'log', ...(worktreeId ? [worktreeId] : []), limit] as const;
export const gitShowQueryKey = (projectId: string, sha: string, worktreeId?: string) =>
  ['sources', projectId, 'git', 'show', ...(worktreeId ? [worktreeId] : []), sha] as const;

export function setGitRemote(
  sourceId: string,
  input: { url: string; credRef?: string },
): Promise<unknown> {
  const orgId = getActiveOrgId();
  const hostId = selfNodeCached();
  if (!orgId || !hostId) {
    throw new ApiError(400, 'No active org or host');
  }
  return apiJson(
    `/api/orgs/${encodeURIComponent(orgId)}/sources/${encodeURIComponent(sourceId)}/git-remote`,
    {
      method: 'POST',
      body: JSON.stringify({ hostId, url: input.url, credRef: input.credRef }),
    },
  );
}

export function refreshSourceVcs(sourceId: string): Promise<{ vcs: unknown }> {
  const orgId = getActiveOrgId();
  if (!orgId) {
    throw new ApiError(400, 'No active org');
  }
  return apiJson(
    `/api/orgs/${encodeURIComponent(orgId)}/sources/${encodeURIComponent(sourceId)}/refresh-vcs`,
    {
      method: 'POST',
    },
  );
}
