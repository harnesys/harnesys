import type { RepositoryWorktree } from '@harnesys/contracts';
import type { GitBranch, GitFileStatus, GitRemoteBranches, GitTag } from '@harnesys/studio-shared';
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
  localBranches: GitBranch[];
  recentBranches: string[];
  recentBranchEntries: GitBranch[];
  remotes: GitRemoteBranches[];
  tags: GitTag[];
  currentBranch: string | null;
  head: string | null;
  detached: boolean;
  hasRemote: boolean;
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
  const localBranches = uniqueBranches(status?.branches?.local);
  const recentBranchEntries = uniqueBranches(status?.branches?.recent);
  return {
    target,
    isPending: worktreesQuery.isPending || statusQuery.isPending,
    branches: localBranches.map((entry) => entry.name),
    localBranches,
    recentBranches: recentBranchEntries.map((entry) => entry.name),
    recentBranchEntries,
    remotes: status?.branches?.remotes ?? [],
    tags: status?.branches?.tags ?? [],
    currentBranch: status ? status.branch : (target?.branch ?? null),
    head: status?.head ?? target?.baseCommit?.slice(0, 7) ?? null,
    detached: status?.detached === true,
    hasRemote: Boolean(status?.remote),
    trackedChanges,
    reservationTitle: issueId ? (issueQuery.data?.issue.title ?? 'Unavailable') : null,
    hasActiveRun: Boolean(target?.activeRunId),
    branchElsewhere: (branch: string) =>
      worktrees.find((row) => row.id !== target?.id && row.branch === branch) ?? null,
  };
}

function uniqueBranches(rows?: GitBranch[]): GitBranch[] {
  const seen = new Set<string>();
  const entries: GitBranch[] = [];
  for (const row of rows ?? []) {
    if (seen.has(row.name)) {
      continue;
    }
    seen.add(row.name);
    entries.push(row);
  }
  return entries;
}
