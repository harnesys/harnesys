import type { GitHookContent, GitHooksMode, GitHooksState } from '@harnesys/studio-shared';
import { apiJson } from './client';
import { type GitCheckoutScope, orgSourceGitPath, resolveGitLocation } from './git';

export const gitHooksQueryKey = (projectId: string, worktreeId?: string) =>
  ['sources', projectId, 'git', 'hooks', worktreeId ?? 'default'] as const;

export async function getGitHooks(
  projectId: string,
  scope?: GitCheckoutScope,
): Promise<GitHooksState> {
  const location = await resolveGitLocation(projectId, scope);
  const q = new URLSearchParams({ hostId: location.hostId, worktreeId: location.worktreeId });
  return apiJson(orgSourceGitPath(projectId, `hooks?${q.toString()}`));
}

export async function getGitHook(
  projectId: string,
  name: string,
  scope?: GitCheckoutScope,
): Promise<GitHookContent> {
  const location = await resolveGitLocation(projectId, scope);
  const q = new URLSearchParams({ hostId: location.hostId, worktreeId: location.worktreeId });
  return apiJson(orgSourceGitPath(projectId, `hooks/${encodeURIComponent(name)}?${q.toString()}`));
}

export async function putGitHook(
  projectId: string,
  name: string,
  input: { content?: string; enabled?: boolean },
  scope?: GitCheckoutScope,
): Promise<{ ok: true }> {
  const location = await resolveGitLocation(projectId, scope);
  return apiJson(orgSourceGitPath(projectId, `hooks/${encodeURIComponent(name)}`), {
    method: 'PUT',
    body: JSON.stringify({ ...input, ...location }),
  });
}

export async function deleteGitHook(
  projectId: string,
  name: string,
  scope?: GitCheckoutScope,
): Promise<{ ok: true }> {
  const location = await resolveGitLocation(projectId, scope);
  const q = new URLSearchParams({ hostId: location.hostId, worktreeId: location.worktreeId });
  return apiJson(orgSourceGitPath(projectId, `hooks/${encodeURIComponent(name)}?${q.toString()}`), {
    method: 'DELETE',
  });
}

export async function setGitHooksConfig(
  projectId: string,
  input: { mode: GitHooksMode; path?: string },
  scope?: GitCheckoutScope,
): Promise<{ ok: true }> {
  const location = await resolveGitLocation(projectId, scope);
  return apiJson(orgSourceGitPath(projectId, 'hooks-config'), {
    method: 'PUT',
    body: JSON.stringify({ ...input, ...location }),
  });
}
