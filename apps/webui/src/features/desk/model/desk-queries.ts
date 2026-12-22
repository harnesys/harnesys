import { queryOptions } from '@tanstack/react-query';
import {
  fetchOrgAgents,
  listAutomations,
  listIssueBoards,
  listIssueLabels,
  listIssues,
  listOrgTerminals,
  listThreads,
  orgDepartmentsQuery,
} from '@/shared/api';
import {
  getOrgGitFileStatus,
  getOrgGitSummary,
  gitOrgFileStatusQueryKey,
  gitOrgSummaryQueryKey,
} from '@/shared/api/git';

export const DESK_QUERY_KEY = ['desk'] as const;

function deskQueryKey(entity: string, scopeId: string) {
  return [...DESK_QUERY_KEY, entity, scopeId] as const;
}

export function deskAgentsQuery(scopeId: string) {
  return queryOptions({
    queryKey: deskQueryKey('agents', scopeId),
    queryFn: () => fetchOrgAgents(scopeId),
    enabled: Boolean(scopeId),
  });
}

export function deskDepartmentsQuery(scopeId: string) {
  return orgDepartmentsQuery(scopeId);
}

export function deskThreadsQuery(scopeId: string, includeArchived = false) {
  return queryOptions({
    queryKey: includeArchived
      ? [...deskQueryKey('threads', scopeId), 'archived']
      : deskQueryKey('threads', scopeId),
    queryFn: () => listThreads(scopeId, { includeArchived }),
    enabled: Boolean(scopeId),
  });
}

export function deskWorkflowThreadsQuery(scopeId: string, includeArchived = false) {
  return queryOptions({
    queryKey: includeArchived
      ? [...deskQueryKey('threads', scopeId), 'workflows', 'archived']
      : [...deskQueryKey('threads', scopeId), 'workflows'],
    queryFn: () =>
      listThreads(scopeId, { includeWorkflows: true, includeArchived }).then((threads) =>
        threads.filter((thread) => thread.kind === 'workflow'),
      ),
    enabled: Boolean(scopeId),
    refetchOnWindowFocus: true,
  });
}

export function deskAutomationsQueryKey(scopeId: string) {
  return deskQueryKey('automations', scopeId);
}

export function deskAutomationsQuery(scopeId: string) {
  return queryOptions({
    queryKey: deskAutomationsQueryKey(scopeId),
    queryFn: () => listAutomations(scopeId),
    enabled: Boolean(scopeId),
  });
}

export function deskBoardsQuery(scopeId: string, includeArchived = false) {
  return queryOptions({
    queryKey: includeArchived
      ? [...deskQueryKey('boards', scopeId), 'archived']
      : deskQueryKey('boards', scopeId),
    queryFn: () => listIssueBoards(scopeId, { includeArchived }),
    enabled: Boolean(scopeId),
  });
}

export function deskLabelsQuery(scopeId: string) {
  return queryOptions({
    queryKey: deskQueryKey('labels', scopeId),
    queryFn: () => listIssueLabels(scopeId),
    enabled: Boolean(scopeId),
  });
}

export function deskIssuesQuery(scopeId: string, includeArchived = false) {
  return queryOptions({
    queryKey: includeArchived
      ? [...deskQueryKey('issues', scopeId), 'archived']
      : deskQueryKey('issues', scopeId),
    queryFn: () => listIssues(scopeId, { includeArchived }),
    enabled: Boolean(scopeId),
  });
}

export const deskTerminalsKey = [...DESK_QUERY_KEY, 'terminals'] as const;

export function deskTerminalsQueryKey(orgId: string, includeArchived = false) {
  return includeArchived
    ? ([...deskTerminalsKey, orgId, 'archived'] as const)
    : ([...deskTerminalsKey, orgId] as const);
}

export function deskTerminalsQuery(orgId: string, includeArchived = false) {
  return queryOptions({
    queryKey: deskTerminalsQueryKey(orgId, includeArchived),
    queryFn: () => listOrgTerminals(orgId, { includeArchived }),
    enabled: Boolean(orgId),
    staleTime: 5000,
  });
}

export function deskGitSummaryQuery(orgId: string) {
  return queryOptions({
    queryKey: gitOrgSummaryQueryKey(orgId),
    queryFn: () => getOrgGitSummary(orgId),
    enabled: Boolean(orgId),
    staleTime: Infinity,
  });
}

export function deskGitFileStatusQuery(orgId: string) {
  return queryOptions({
    queryKey: gitOrgFileStatusQueryKey(orgId),
    queryFn: () => getOrgGitFileStatus(orgId),
    enabled: Boolean(orgId),
    staleTime: Infinity,
  });
}
