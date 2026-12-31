import type { GitCompareResponse } from '@harnesys/studio-shared';
import { apiJson } from './client';
import { type GitCheckoutScope, orgSourceGitPath, resolveGitLocation } from './git';

export async function compareGitRefs(
  projectId: string,
  input: { ref: string; against?: string },
  scope?: GitCheckoutScope,
): Promise<GitCompareResponse> {
  const location = await resolveGitLocation(projectId, scope);
  const q = new URLSearchParams({
    ...location,
    ref: input.ref,
    ...(input.against ? { against: input.against } : {}),
  });
  return apiJson(orgSourceGitPath(projectId, `compare?${q.toString()}`));
}

export async function renameGitBranch(
  projectId: string,
  input: { oldName: string; newName: string },
  scope?: GitCheckoutScope,
): Promise<{ ok: true }> {
  const location = await resolveGitLocation(projectId, scope);
  return apiJson(orgSourceGitPath(projectId, 'branch/rename'), {
    method: 'POST',
    body: JSON.stringify({ ...input, ...location }),
  });
}

export async function updateGitBranch(
  projectId: string,
  branch: string,
  scope?: GitCheckoutScope,
): Promise<{ ok: true }> {
  const location = await resolveGitLocation(projectId, scope);
  return apiJson(orgSourceGitPath(projectId, 'branch/update'), {
    method: 'POST',
    body: JSON.stringify({ branch, ...location }),
  });
}

export async function rebaseGitBranch(
  projectId: string,
  onto: string,
  scope?: GitCheckoutScope,
): Promise<{ ok: true }> {
  const location = await resolveGitLocation(projectId, scope);
  return apiJson(orgSourceGitPath(projectId, 'rebase'), {
    method: 'POST',
    body: JSON.stringify({ onto, ...location }),
  });
}

export async function deleteGitTag(
  projectId: string,
  tag: string,
  scope?: GitCheckoutScope,
): Promise<{ ok: true }> {
  const location = await resolveGitLocation(projectId, scope);
  return apiJson(orgSourceGitPath(projectId, 'tag/delete'), {
    method: 'POST',
    body: JSON.stringify({ tag, ...location }),
  });
}

export async function deleteRemoteGitBranch(
  projectId: string,
  input: { remote: string; branch: string },
  scope?: GitCheckoutScope,
): Promise<{ ok: true }> {
  const location = await resolveGitLocation(projectId, scope);
  return apiJson(orgSourceGitPath(projectId, 'remote-branch/delete'), {
    method: 'POST',
    body: JSON.stringify({ ...input, ...location }),
  });
}

export async function pushGitRef(
  projectId: string,
  scope: GitCheckoutScope | undefined,
  options: { ref: string; tag?: boolean },
): Promise<{ ok: true }> {
  const location = await resolveGitLocation(projectId, scope);
  return apiJson(orgSourceGitPath(projectId, 'push'), {
    method: 'POST',
    body: JSON.stringify({
      ...location,
      ref: options.ref,
      ...(options.tag === true ? { tag: true } : {}),
    }),
  });
}
