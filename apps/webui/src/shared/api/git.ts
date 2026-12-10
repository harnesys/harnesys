import type {
  EventsWatchGitFileStatusFrame,
  EventsWatchGitSummaryFrame,
  GitCommitDetail,
  GitCommitSummary,
  GitDiffResponse,
  GitFileStatusResponse,
  GitMachineInfo,
  GitOrgFileStatus,
  GitSourceSummary,
  GitStatusResponse,
} from '@harnesys/studio-shared';
import type { QueryClient } from '@tanstack/react-query';
import { getActiveOrgId } from './active-org';
import { ApiError, apiJson } from './client';
import { eventsWatchUrl, watchEventSource } from './events';
import { selfNodeCached } from './fleet';
import { getSourceHostStatus, refreshGitSource, switchGitBranch } from './sources';

function orgSourceGitPath(sourceId: string, suffix: string): string {
  const orgId = getActiveOrgId();
  if (!orgId) {
    throw new ApiError(400, 'No active org');
  }
  return `/api/orgs/${encodeURIComponent(orgId)}/sources/${encodeURIComponent(sourceId)}/git/${suffix}`;
}

async function resolveGitLocation(
  sourceId: string,
): Promise<{ hostId: string; worktreeId: string }> {
  const hostId = selfNodeCached();
  if (!hostId) {
    throw new ApiError(400, 'Host id is required');
  }
  const orgId = getActiveOrgId();
  if (!orgId) {
    throw new ApiError(400, 'No active org');
  }
  const status = await getSourceHostStatus(orgId, sourceId);
  const row = status.statuses.find((item) => item.hostId === hostId) ?? status.statuses[0];
  const worktreeId = row?.defaultWorktreeId;
  if (!worktreeId) {
    throw new ApiError(400, 'Prepare this source on the node before git operations');
  }
  return { hostId: row?.hostId ?? hostId, worktreeId };
}

export async function getGitStatus(projectId: string): Promise<GitStatusResponse> {
  const location = await resolveGitLocation(projectId);
  const q = new URLSearchParams(location);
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
  subPath = '',
): Promise<GitFileStatusResponse> {
  const location = await resolveGitLocation(projectId);
  const q = new URLSearchParams({
    ...location,
    ...(subPath ? { path: subPath } : {}),
  });
  return apiJson(orgSourceGitPath(projectId, `file-status?${q.toString()}`));
}

export async function checkoutGitBranch(projectId: string, branch: string): Promise<{ ok: true }> {
  const orgId = getActiveOrgId();
  if (!orgId) {
    throw new ApiError(400, 'No active org');
  }
  const location = await resolveGitLocation(projectId);
  await switchGitBranch(orgId, projectId, branch, location.hostId, location.worktreeId);
  return { ok: true };
}

export async function mergeGitBranch(projectId: string, branch: string): Promise<{ ok: true }> {
  const orgId = getActiveOrgId();
  if (!orgId) {
    throw new ApiError(400, 'No active org');
  }
  const location = await resolveGitLocation(projectId);
  return apiJson(orgSourceGitPath(projectId, 'merge'), {
    method: 'POST',
    body: JSON.stringify({ branch, ...location }),
  });
}

export async function createGitBranch(
  projectId: string,
  input: {
    name: string;
    checkout?: boolean;
    from?: string;
  },
): Promise<{ ok: true }> {
  const location = await resolveGitLocation(projectId);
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
): Promise<{ ok: true }> {
  const location = await resolveGitLocation(projectId);
  return apiJson(orgSourceGitPath(projectId, 'commit'), {
    method: 'POST',
    body: JSON.stringify({ message, paths, ...location, ...(amend ? { amend: true } : {}) }),
  });
}

export async function generateCommitMessage(
  projectId: string,
  paths: string[],
): Promise<{ message: string }> {
  const location = await resolveGitLocation(projectId);
  return apiJson(orgSourceGitPath(projectId, 'generate-message'), {
    method: 'POST',
    body: JSON.stringify({ paths, ...location }),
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

export async function pushGit(projectId: string): Promise<{ ok: true }> {
  const location = await resolveGitLocation(projectId);
  return apiJson(orgSourceGitPath(projectId, 'push'), {
    method: 'POST',
    body: JSON.stringify(location),
  });
}

export async function pullGit(projectId: string): Promise<{ ok: true }> {
  const orgId = getActiveOrgId();
  if (!orgId) {
    throw new ApiError(400, 'No active org');
  }
  const location = await resolveGitLocation(projectId);
  await refreshGitSource(orgId, projectId, location.hostId, location.worktreeId);
  return { ok: true };
}

export async function stageGit(projectId: string, paths: string[] = []): Promise<{ ok: true }> {
  const location = await resolveGitLocation(projectId);
  return apiJson(orgSourceGitPath(projectId, 'add'), {
    method: 'POST',
    body: JSON.stringify({ paths, ...location }),
  });
}

export async function unstageGit(projectId: string, paths: string[] = []): Promise<{ ok: true }> {
  const location = await resolveGitLocation(projectId);
  return apiJson(orgSourceGitPath(projectId, 'unstage'), {
    method: 'POST',
    body: JSON.stringify({ paths, ...location }),
  });
}

export async function discardGit(
  projectId: string,
  paths: string[] = [],
  untrackedPaths: string[] = [],
): Promise<{ ok: true }> {
  const location = await resolveGitLocation(projectId);
  return apiJson(orgSourceGitPath(projectId, 'discard'), {
    method: 'POST',
    body: JSON.stringify({ paths, untrackedPaths, ...location }),
  });
}

export async function fetchGit(projectId: string): Promise<{ ok: true }> {
  const location = await resolveGitLocation(projectId);
  return apiJson(orgSourceGitPath(projectId, 'fetch'), {
    method: 'POST',
    body: JSON.stringify(location),
  });
}

export async function revertGit(projectId: string, sha: string): Promise<{ ok: true }> {
  const location = await resolveGitLocation(projectId);
  return apiJson(orgSourceGitPath(projectId, 'revert'), {
    method: 'POST',
    body: JSON.stringify({ sha, ...location }),
  });
}

export async function getGitLog(
  projectId: string,
  limit = 50,
): Promise<{ commits: GitCommitSummary[] }> {
  const location = await resolveGitLocation(projectId);
  const q = new URLSearchParams({ ...location, limit: String(limit) });
  return apiJson(orgSourceGitPath(projectId, `log?${q.toString()}`));
}

export async function getGitShow(projectId: string, sha: string): Promise<GitCommitDetail> {
  const location = await resolveGitLocation(projectId);
  const q = new URLSearchParams({ ...location, sha });
  return apiJson(orgSourceGitPath(projectId, `show?${q.toString()}`));
}

export async function getGitDiff(projectId: string, filePath: string): Promise<GitDiffResponse> {
  const location = await resolveGitLocation(projectId);
  const q = new URLSearchParams({ ...location, path: filePath });
  return apiJson(orgSourceGitPath(projectId, `diff?${q.toString()}`));
}

export function getOrgGitSummary(orgId: string): Promise<GitSourceSummary[]> {
  return apiJson(`/api/orgs/${encodeURIComponent(orgId)}/git/summary`);
}

export function getOrgGitFileStatus(orgId: string): Promise<GitOrgFileStatus[]> {
  return apiJson(`/api/orgs/${encodeURIComponent(orgId)}/git/file-status`);
}

export function watchGitSummary(
  onData: (summaries: GitSourceSummary[]) => void,
  orgId?: string,
): () => void {
  return watchEventSource(
    eventsWatchUrl,
    'git-summary',
    (data) => {
      try {
        const frame = JSON.parse(data) as EventsWatchGitSummaryFrame;
        onData(frame.summaries);
      } catch {
        // ignore malformed frames
      }
    },
    orgId === undefined ? undefined : { orgId },
  );
}

export function watchGitFileStatus(
  onData: (frame: EventsWatchGitFileStatusFrame) => void,
  orgId?: string,
): () => void {
  return watchEventSource(
    eventsWatchUrl,
    'git-file-status',
    (data) => {
      try {
        onData(JSON.parse(data) as EventsWatchGitFileStatusFrame);
      } catch {
        // ignore malformed frames
      }
    },
    orgId === undefined ? undefined : { orgId },
  );
}

export const gitStatusQueryKey = (projectId: string) =>
  ['sources', projectId, 'git', 'status'] as const;
export const gitOrgSummaryQueryKey = (orgId: string) => ['orgs', orgId, 'git', 'summary'] as const;
export const gitOrgFileStatusQueryKey = (orgId: string) =>
  ['orgs', orgId, 'git', 'file-status'] as const;
export const gitMachineInfoQueryKey = (orgId: string) => ['orgs', orgId, 'git', 'machine'] as const;
export const gitFileStatusQueryKey = (projectId: string, subPath = '') =>
  ['sources', projectId, 'git', 'file-status', subPath] as const;
export function invalidateGitOrgSummary(qc: QueryClient): void {
  const orgId = getActiveOrgId();
  if (orgId) {
    void qc.invalidateQueries({ queryKey: gitOrgSummaryQueryKey(orgId) });
  }
}
export function refreshGitFileStatus(qc: QueryClient, projectId: string): void {
  void qc
    .fetchQuery({
      queryKey: gitFileStatusQueryKey(projectId),
      queryFn: () => getGitFileStatus(projectId),
      staleTime: 0,
    })
    .catch(() => undefined);
  void qc.invalidateQueries({ queryKey: ['projects', projectId, 'git', 'file-status'] });
}
export const gitDiffQueryKey = (projectId: string, filePath: string) =>
  ['sources', projectId, 'git', 'diff', filePath] as const;
export const gitLogQueryKey = (projectId: string, limit = 50) =>
  ['sources', projectId, 'git', 'log', limit] as const;
export const gitShowQueryKey = (projectId: string, sha: string) =>
  ['sources', projectId, 'git', 'show', sha] as const;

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
