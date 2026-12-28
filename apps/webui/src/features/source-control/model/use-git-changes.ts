import type {
  GitFileStatusResponse,
  GitSourceSummary,
  GitStatusCounts,
  GitStatusResponse,
} from '@harnesys/studio-shared';
import { countGitFileStatuses } from '@harnesys/studio-shared';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useActiveOrgStore } from '@/entities/org-machine';
import { type Project, useProjects } from '@/entities/project';
import { deskGitSummaryQuery } from '@/features/desk';
import {
  checkoutGitFileStatusQueryKey,
  checkoutGitStatusQueryKey,
  type GitCheckoutScope,
  getCheckoutGitFileStatus,
  getCheckoutGitStatus,
  getGitFileStatus,
  getGitStatus,
  gitFileStatusQueryKey,
  gitStatusQueryKey,
} from '@/shared/api/git';
import {
  listRepositoryWorktrees,
  type RepositoryWorktree,
  repositoryWorktreesQueryKey,
} from '@/shared/api/repository-worktrees';
import { useStudioLocation } from '@/shared/config/location';
import { deriveFileEntries, type FileEntry } from './source-control';

export type GitStatus = Extract<
  GitStatusResponse,
  {
    isGit: true;
  }
>;

export interface GitFileChanges {
  files: FileEntry[];
  counts: GitStatusCounts;
}

export interface GitProjectChanges {
  project: Project;
  worktree: RepositoryWorktree | null;
  scope?: GitCheckoutScope;
  files: FileEntry[];
  counts: GitStatusCounts;
  branch: string | null;
  head: string | null;
  ahead: number;
  behind: number;
  remote: boolean;
}

export function gitEntryKey(entry: GitProjectChanges): string {
  return entry.worktree ? `${entry.project.id}:${entry.worktree.id}` : entry.project.id;
}

export function gitDirtyFileCount(changes: GitProjectChanges[]): number {
  let total = 0;
  for (const change of changes) {
    total += change.files.length;
  }
  return total;
}

export function useOrgGitSummaries(): GitSourceSummary[] | null {
  const { orgId: routeOrgId } = useStudioLocation();
  const storeOrgId = useActiveOrgStore((state) => state.orgId);
  const orgId = routeOrgId ?? storeOrgId;
  const summaryQuery = useQuery({
    ...deskGitSummaryQuery(orgId ?? ''),
    enabled: false,
  });
  return orgId ? (summaryQuery.data ?? null) : null;
}

export function useGitStatus(projectId: string, scope?: GitCheckoutScope): GitStatus | null {
  const projectQuery = useProjects();
  const project = projectQuery.data?.find((row) => row.id === projectId);
  const query = useQuery({
    queryKey: scope
      ? checkoutGitStatusQueryKey(projectId, scope.worktreeId)
      : gitStatusQueryKey(projectId),
    queryFn: () => (scope ? getCheckoutGitStatus(projectId, scope) : getGitStatus(projectId)),
    enabled: Boolean(projectId) && Boolean(project?.hasGit),
    staleTime: scope ? 0 : Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  return query.data?.isGit ? query.data : null;
}

export function useGitFileChanges(projectId: string, scope?: GitCheckoutScope): GitFileChanges {
  const query = useQuery({
    queryKey: scope
      ? checkoutGitFileStatusQueryKey(projectId, scope.worktreeId)
      : gitFileStatusQueryKey(projectId),
    queryFn: () =>
      scope ? getCheckoutGitFileStatus(projectId, scope) : getGitFileStatus(projectId),
    enabled: Boolean(scope),
  });
  const response = query.data;
  const map = response?.map ?? {};
  return {
    files: deriveFileEntries(response),
    counts: countGitFileStatuses(map),
  };
}

function buildPrimaryChange(
  project: Project,
  response: GitFileStatusResponse | undefined,
  summary: GitSourceSummary | undefined,
): GitProjectChanges {
  const isGit = summary?.isGit ?? false;
  return {
    project,
    worktree: null,
    files: deriveFileEntries(response),
    counts: countGitFileStatuses(response?.map ?? {}),
    branch: isGit ? (summary?.branch ?? null) : null,
    head: isGit ? (summary?.head ?? null) : null,
    ahead: isGit ? (summary?.ahead ?? 0) : 0,
    behind: isGit ? (summary?.behind ?? 0) : 0,
    remote: isGit ? (summary?.remote ?? false) : false,
  };
}

function buildWorktreeChange(
  project: Project,
  worktree: RepositoryWorktree,
  scope: GitCheckoutScope,
  status: GitStatusResponse | undefined,
  fileStatus: GitFileStatusResponse | undefined,
): GitProjectChanges {
  const statusGit = status?.isGit ? status : null;
  return {
    project,
    worktree,
    scope,
    files: deriveFileEntries(fileStatus),
    counts: countGitFileStatuses(fileStatus?.map ?? {}),
    branch: statusGit?.branch ?? worktree.branch,
    head: statusGit?.head ?? worktree.baseCommit?.slice(0, 7) ?? null,
    ahead: statusGit?.ahead ?? 0,
    behind: statusGit?.behind ?? 0,
    remote: Boolean(statusGit?.remote),
  };
}

export interface UseGitChangesOptions {
  includeWorktrees?: boolean;
}

export function useGitChanges(options?: UseGitChangesOptions): GitProjectChanges[] {
  const includeWorktrees = options?.includeWorktrees ?? true;
  const { orgId: routeOrgId } = useStudioLocation();
  const storeOrgId = useActiveOrgStore((state) => state.orgId);
  const orgId = routeOrgId ?? storeOrgId;
  const projects = useProjects().data ?? [];
  const gitProjects = projects.filter((project) => project.hasGit);
  const results = useQueries({
    queries: gitProjects.map((project) => ({
      queryKey: gitFileStatusQueryKey(project.id),
      queryFn: () => getGitFileStatus(project.id),
      enabled: false,
    })),
  });
  const worktreeResults = useQueries({
    queries: includeWorktrees
      ? gitProjects.map((project) => ({
          queryKey: repositoryWorktreesQueryKey(orgId ?? '', project.id),
          queryFn: () => listRepositoryWorktrees(orgId ?? '', project.id),
          enabled: Boolean(orgId),
          staleTime: 15000,
        }))
      : [],
  });
  const worktreeCheckouts: Array<{
    project: Project;
    worktree: RepositoryWorktree;
    scope: GitCheckoutScope;
  }> = [];
  if (includeWorktrees) {
    gitProjects.forEach((project, index) => {
      const worktrees = worktreeResults[index]?.data?.worktrees ?? [];
      for (const worktree of worktrees) {
        if (worktree.state !== 'ready' || worktree.isPrimary) {
          continue;
        }
        worktreeCheckouts.push({
          project,
          worktree,
          scope: { hostId: worktree.hostId, worktreeId: worktree.id },
        });
      }
    });
  }
  const worktreeStatusResults = useQueries({
    queries: worktreeCheckouts.map(({ project, scope }) => ({
      queryKey: checkoutGitStatusQueryKey(project.id, scope.worktreeId),
      queryFn: () => getCheckoutGitStatus(project.id, scope),
      staleTime: 10000,
      refetchInterval: 15000,
      refetchOnWindowFocus: true,
    })),
  });
  const worktreeFileResults = useQueries({
    queries: worktreeCheckouts.map(({ project, scope }) => ({
      queryKey: checkoutGitFileStatusQueryKey(project.id, scope.worktreeId),
      queryFn: () => getCheckoutGitFileStatus(project.id, scope),
      staleTime: 10000,
      refetchInterval: 15000,
      refetchOnWindowFocus: true,
    })),
  });
  const summaries = useOrgGitSummaries() ?? [];
  const bySource = new Map(summaries.map((summary) => [summary.sourceId, summary]));
  const worktreesByProject = new Map<
    string,
    Array<{ index: number; worktree: RepositoryWorktree; scope: GitCheckoutScope }>
  >();
  worktreeCheckouts.forEach((checkout, index) => {
    const list = worktreesByProject.get(checkout.project.id) ?? [];
    list.push({ index, worktree: checkout.worktree, scope: checkout.scope });
    worktreesByProject.set(checkout.project.id, list);
  });
  const changes: GitProjectChanges[] = [];
  gitProjects.forEach((project, index) => {
    changes.push(buildPrimaryChange(project, results[index]?.data, bySource.get(project.id)));
    for (const item of worktreesByProject.get(project.id) ?? []) {
      changes.push(
        buildWorktreeChange(
          project,
          item.worktree,
          item.scope,
          worktreeStatusResults[item.index]?.data,
          worktreeFileResults[item.index]?.data,
        ),
      );
    }
  });
  return changes;
}
