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
  files: FileEntry[];
  counts: GitStatusCounts;
  branch: string | null;
  head: string | null;
  ahead: number;
  behind: number;
  remote: boolean;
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

export function useGitChanges(): GitProjectChanges[] {
  const projects = useProjects().data ?? [];
  const gitProjects = projects.filter((project) => project.hasGit);
  const results = useQueries({
    queries: gitProjects.map((project) => ({
      queryKey: gitFileStatusQueryKey(project.id),
      queryFn: () => getGitFileStatus(project.id),
      enabled: false,
    })),
  });
  const summaries = useOrgGitSummaries() ?? [];
  const bySource = new Map(summaries.map((summary) => [summary.sourceId, summary]));
  const changes: GitProjectChanges[] = [];
  gitProjects.forEach((project, index) => {
    const response: GitFileStatusResponse | undefined = results[index]?.data;
    const map = response?.map ?? {};
    const summary = bySource.get(project.id);
    const isGit = summary?.isGit ?? false;
    changes.push({
      project,
      files: deriveFileEntries(response),
      counts: countGitFileStatuses(map),
      branch: isGit ? (summary?.branch ?? null) : null,
      head: isGit ? (summary?.head ?? null) : null,
      ahead: isGit ? (summary?.ahead ?? 0) : 0,
      behind: isGit ? (summary?.behind ?? 0) : 0,
      remote: isGit ? (summary?.remote ?? false) : false,
    });
  });
  return changes;
}
