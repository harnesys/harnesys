import type {
  GitFileStatus,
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
  getGitFileStatus,
  getGitStatus,
  gitFileStatusQueryKey,
  gitStatusQueryKey,
} from '@/shared/api/git';
import { useStudioLocation } from '@/shared/config/location';
import { deriveFileGroups, type FileGroups } from './source-control';

export type GitStatus = Extract<
  GitStatusResponse,
  {
    isGit: true;
  }
>;

export interface GitFileRow {
  path: string;
  status: GitFileStatus;
}

export interface GitFileChanges {
  files: GitFileRow[];
  groups: FileGroups;
  counts: GitStatusCounts;
  truncated: boolean;
}

export interface GitProjectChanges {
  project: Project;
  files: GitFileRow[];
  groups: FileGroups;
  counts: GitStatusCounts;
  truncated: boolean;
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

export function useGitStatus(projectId: string): GitStatus | null {
  const projectQuery = useProjects();
  const project = projectQuery.data?.find((row) => row.id === projectId);
  const query = useQuery({
    queryKey: gitStatusQueryKey(projectId),
    queryFn: () => getGitStatus(projectId),
    enabled: Boolean(projectId) && Boolean(project?.hasGit),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  return query.data?.isGit ? query.data : null;
}

export function useGitFileChanges(projectId: string): GitFileChanges {
  const query = useQuery({
    queryKey: gitFileStatusQueryKey(projectId),
    queryFn: () => getGitFileStatus(projectId),
    enabled: false,
  });
  const response = query.data;
  const map = response?.map ?? {};
  const groups = deriveFileGroups(response);
  return {
    files: groups.files,
    groups,
    counts: countGitFileStatuses(map),
    truncated: response?.truncated ?? false,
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
    const groups = deriveFileGroups(response);
    const truncated = response?.truncated ?? false;
    const summary = bySource.get(project.id);
    const isGit = summary?.isGit ?? false;
    changes.push({
      project,
      files: groups.files,
      groups,
      counts: countGitFileStatuses(map),
      truncated,
      branch: isGit ? (summary?.branch ?? null) : null,
      head: isGit ? (summary?.head ?? null) : null,
      ahead: isGit ? (summary?.ahead ?? 0) : 0,
      behind: isGit ? (summary?.behind ?? 0) : 0,
      remote: isGit ? (summary?.remote ?? false) : false,
    });
  });
  return changes;
}
