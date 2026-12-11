import type {
  CreateRepositoryWorktreeBody,
  DeleteRepositoryWorktreeResponse,
  ListRepositoryWorktreesResponse,
  RepositoryWorktree,
  SwitchWorktreeBranchBody,
  SwitchWorktreeBranchResponse,
  WorktreePreviewBody,
  WorktreePreviewResponse,
} from '@harnesys/contracts';
import { getActiveOrgId } from './active-org';
import { ApiError, apiJson } from './client';

export type { RepositoryWorktree };

function worktreesBase(orgId: string, sourceId: string): string {
  return `/api/orgs/${encodeURIComponent(orgId)}/sources/${encodeURIComponent(sourceId)}/worktrees`;
}

function requireOrgId(): string {
  const orgId = getActiveOrgId();
  if (!orgId) {
    throw new ApiError(400, 'No active organization');
  }
  return orgId;
}

export function repositoryWorktreesQueryKey(orgId: string, sourceId: string) {
  return ['sources', orgId, sourceId, 'worktrees'] as const;
}

export function listRepositoryWorktrees(
  orgId: string,
  sourceId: string,
): Promise<ListRepositoryWorktreesResponse> {
  return apiJson(worktreesBase(orgId, sourceId));
}

export function previewRepositoryWorktree(
  sourceId: string,
  body: WorktreePreviewBody,
): Promise<WorktreePreviewResponse> {
  return apiJson(`${worktreesBase(requireOrgId(), sourceId)}/preview`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function createRepositoryWorktree(
  orgId: string,
  sourceId: string,
  body: CreateRepositoryWorktreeBody,
): Promise<RepositoryWorktree> {
  return apiJson(worktreesBase(orgId, sourceId), {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function switchWorktreeBranch(
  sourceId: string,
  worktreeId: string,
  body: SwitchWorktreeBranchBody,
): Promise<SwitchWorktreeBranchResponse> {
  return apiJson(
    `${worktreesBase(requireOrgId(), sourceId)}/${encodeURIComponent(worktreeId)}/switch`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  );
}

export function repositoryWorktreeDeleteFailureText(errorCode: string | undefined): string {
  if (errorCode === 'WORKTREE_NOT_CLEAN') {
    return 'Worktree has uncommitted or unpushed changes';
  }
  if (errorCode === 'BRANCH_IN_USE') {
    return 'Branch is checked out in another worktree';
  }
  if (errorCode === 'SOURCE_NOT_READY') {
    return 'Source is not ready';
  }
  return 'Delete worktree failed';
}

export function deleteRepositoryWorktree(
  orgId: string,
  sourceId: string,
  worktreeId: string,
): Promise<DeleteRepositoryWorktreeResponse> {
  return apiJson(`${worktreesBase(orgId, sourceId)}/${encodeURIComponent(worktreeId)}`, {
    method: 'DELETE',
  });
}
