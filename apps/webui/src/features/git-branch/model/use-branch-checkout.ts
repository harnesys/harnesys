import type { RepositoryWorktree } from '@harnesys/contracts';
import type { GitFileStatus } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { getActiveOrgId } from '@/shared/api/active-org';
import { selfNodeCached } from '@/shared/api/fleet';
import {
  checkoutGitFileStatusQueryKey,
  checkoutGitStatusQueryKey,
  getCheckoutGitFileStatus,
  getCheckoutGitStatus,
} from '@/shared/api/git';
import { getIssueDetail } from '@/shared/api/issue-detail';
import {
  listRepositoryWorktrees,
  repositoryWorktreesQueryKey,
} from '@/shared/api/repository-worktrees';

export interface BranchCheckoutState {
  target: RepositoryWorktree | null;
  isPending: boolean;
  branches: string[];
  recentBranches: string[];
  currentBranch: string | null;
  trackedChanges: string[];
  reservationTitle: string | null;
  hasActiveRun: boolean;
  branchElsewhere: (branch: string) => RepositoryWorktree | null;
}

const TRACKED_BLOCKING_STATUSES = new Set<GitFileStatus>([
  'modified',
  'staged',
  'added',
  'deleted',
  'renamed',
  'conflicted',
]);

export function useBranchCheckout(sourceId: string, worktreeId?: string): BranchCheckoutState {
  const orgId = getActiveOrgId() ?? '';
  const hostId = selfNodeCached();
  const worktreesQuery = useQuery({
    queryKey: repositoryWorktreesQueryKey(orgId, sourceId),
    queryFn: () => listRepositoryWorktrees(orgId, sourceId),
    enabled: Boolean(orgId && sourceId),
  });
  const worktrees = worktreesQuery.data?.worktrees ?? [];
  const primary =
    worktrees.find((row) => row.isPrimary && (!hostId || row.hostId === hostId)) ?? null;
  const target = worktreeId ? (worktrees.find((row) => row.id === worktreeId) ?? null) : primary;
  const statusQuery = useQuery({
    queryKey: checkoutGitStatusQueryKey(sourceId, target?.id ?? ''),
    queryFn: () => {
      if (!target) {
        throw new Error('Checkout is not ready');
      }
      return getCheckoutGitStatus(sourceId, {
        hostId: target.hostId,
        worktreeId: target.id,
      });
    },
    enabled: Boolean(sourceId && target),
  });
  const fileStatusQuery = useQuery({
    queryKey: checkoutGitFileStatusQueryKey(sourceId, target?.id ?? ''),
    queryFn: () => {
      if (!target) {
        throw new Error('Checkout is not ready');
      }
      return getCheckoutGitFileStatus(sourceId, {
        hostId: target.hostId,
        worktreeId: target.id,
      });
    },
    enabled: Boolean(sourceId && target),
  });
  const issueId = target?.issueId ?? null;
  const issueQuery = useQuery({
    queryKey: ['issues', orgId, issueId, 'worktree-reservation'] as const,
    queryFn: () => getIssueDetail(orgId, issueId ?? ''),
    enabled: Boolean(orgId && issueId),
    staleTime: 60000,
  });
  const status = statusQuery.data?.isGit ? statusQuery.data : null;
  const trackedChanges = Object.entries(fileStatusQuery.data?.map ?? {})
    .filter(([, status]) => TRACKED_BLOCKING_STATUSES.has(status))
    .map(([path]) => path)
    .sort((a, b) => a.localeCompare(b));
  return {
    target,
    isPending: worktreesQuery.isPending || statusQuery.isPending,
    branches: branchNames(status?.branches?.local),
    recentBranches: branchNames(status?.branches?.recent),
    currentBranch: status?.branch ?? target?.branch ?? null,
    trackedChanges,
    reservationTitle: issueId ? (issueQuery.data?.issue.title ?? 'Unavailable') : null,
    hasActiveRun: Boolean(target?.activeRunId),
    branchElsewhere: (branch: string) =>
      worktrees.find((row) => row.id !== target?.id && row.branch === branch) ?? null,
  };
}

function branchNames(rows?: { name: string }[]): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const row of rows ?? []) {
    if (seen.has(row.name)) {
      continue;
    }
    seen.add(row.name);
    names.push(row.name);
  }
  return names;
}
