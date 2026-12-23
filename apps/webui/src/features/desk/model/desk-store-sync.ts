import type { GitSourceSummary, GitStatusResponse } from '@harnesys/studio-shared';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { toClientAgentFromPublic, useAgentStore } from '@/entities/agent';
import { toClientAutomation, useAutomationStore } from '@/entities/automation';
import { toClientDepartment, useDepartmentStore } from '@/entities/department';
import { useIssueBoardStore, useIssueLabelStore, useIssueStore } from '@/entities/issue';
import { toClientThread, useThreadStore } from '@/entities/thread';
import { syncRunStateFromThread } from '@/features/send-message/model/sync-run-state';
import type { ListThreadsQueryOptions } from '@/shared/api';
import { archivedAutomationsQueryKey } from '@/shared/api/automations';
import { watchAutomationsEvents } from '@/shared/api/events';
import {
  gitFileStatusQueryKey,
  gitOrgSummaryQueryKey,
  gitStatusQueryKey,
  watchGitFileStatus,
  watchGitSummary,
} from '@/shared/api/git';
import { useArchiveView } from '@/widgets/project-sidebar/model/archive-view.store';
import { useThreadLoadOptions } from '@/widgets/project-sidebar/model/thread-load-scope';
import {
  deskAgentsQuery,
  deskAutomationsQuery,
  deskAutomationsQueryKey,
  deskBoardsQuery,
  deskDepartmentsQuery,
  deskGitFileStatusQuery,
  deskGitSummaryQuery,
  deskIssuesQuery,
  deskLabelsQuery,
  deskTerminalsQuery,
  deskThreadsQuery,
} from './desk-queries';

function settled(result: { isSuccess: boolean; isError: boolean } | undefined): boolean {
  return result !== undefined && (result.isSuccess || result.isError);
}

export type DeskSliceName = 'agents' | 'threads' | 'boards' | 'labels' | 'issues' | 'departments';

const ALL_DESK_SLICES: readonly DeskSliceName[] = [
  'agents',
  'threads',
  'boards',
  'labels',
  'issues',
  'departments',
];

export const THREAD_DESK_SLICES: readonly DeskSliceName[] = ['agents', 'threads'];

export const SIDEBAR_DESK_SLICES: readonly DeskSliceName[] = [
  'agents',
  'threads',
  'boards',
  'issues',
  'departments',
];

function useDeskSlices(scopeId: string, threadOptions: ListThreadsQueryOptions) {
  return useQueries({
    queries: [
      deskAgentsQuery(scopeId),
      deskThreadsQuery(scopeId, threadOptions),
      deskBoardsQuery(scopeId),
      deskLabelsQuery(scopeId),
      deskIssuesQuery(scopeId),
      deskDepartmentsQuery(scopeId),
    ],
    combine: (results) => {
      const [agents, threads, boards, labels, issues, departments] = results;
      const threadsDisabled = threadOptions.categories?.length === 0;
      const settledBySlice: Record<DeskSliceName, boolean> = {
        agents: settled(agents),
        threads: settled(threads) || threadsDisabled,
        boards: settled(boards),
        labels: settled(labels),
        issues: settled(issues),
        departments: settled(departments),
      };
      return {
        ready: Object.values(settledBySlice).every(Boolean),
        settledBySlice,
        agents: agents?.data,
        threads: threads?.data,
        boards: boards?.data,
        labels: labels?.data,
        issues: issues?.data,
        departments: departments?.data,
      };
    },
  });
}

function deskSliceQuery(
  slice: DeskSliceName,
  scopeId: string,
  threadOptions: ListThreadsQueryOptions,
) {
  switch (slice) {
    case 'agents':
      return deskAgentsQuery(scopeId);
    case 'threads':
      return deskThreadsQuery(scopeId, threadOptions);
    case 'boards':
      return deskBoardsQuery(scopeId);
    case 'labels':
      return deskLabelsQuery(scopeId);
    case 'issues':
      return deskIssuesQuery(scopeId);
    case 'departments':
      return deskDepartmentsQuery(scopeId);
  }
}

function useDeskSettled(scopeId: string, slices: readonly DeskSliceName[]) {
  const threadOptions = useThreadLoadOptions();
  const selected = ALL_DESK_SLICES.filter((slice) => slices.includes(slice));
  return useQueries({
    queries: selected.map((slice) => deskSliceQuery(slice, scopeId, threadOptions)),
    combine: (results) => {
      const settledBySlice: Record<DeskSliceName, boolean> = {
        agents: false,
        threads: false,
        boards: false,
        labels: false,
        issues: false,
        departments: false,
      };
      for (const slice of selected) {
        const index = selected.indexOf(slice);
        settledBySlice[slice] =
          settled(results[index]) ||
          (slice === 'threads' && threadOptions.categories?.length === 0);
      }
      return settledBySlice;
    },
  });
}

export function useDeskReady(
  scopeId: string | null,
  slices: readonly DeskSliceName[] = ALL_DESK_SLICES,
): boolean {
  const settledBySlice = useDeskSettled(scopeId ?? '', slices);
  return scopeId === null || slices.every((slice) => settledBySlice[slice]);
}

export function useDeskOrgExtrasSync(orgId: string | null): void {
  const queryClient = useQueryClient();
  useQuery(deskTerminalsQuery(orgId ?? ''));
  // Инициализируем кэш git summary один раз при монтировании DeskSync — это
  // единственное место, которое делает первый HTTP-фетч summary. Далее
  // обновления только через SSE (setQueryData) — без HTTP.
  useQuery({ ...deskGitSummaryQuery(orgId ?? ''), enabled: Boolean(orgId) });
  const fileStatusQuery = useQuery({
    ...deskGitFileStatusQuery(orgId ?? ''),
    enabled: Boolean(orgId),
  });
  // Гидрация единого источника изменений: одна bulk-выгрузка карт по всем
  // git-источникам раскладывается в per-source кэши. Дальше только SSE.
  useEffect(() => {
    if (!fileStatusQuery.data) {
      return;
    }
    for (const entry of fileStatusQuery.data) {
      queryClient.setQueryData(gitFileStatusQueryKey(entry.sourceId), {
        map: entry.map,
        stagedPaths: entry.stagedPaths,
        unstagedPaths: entry.unstagedPaths,
      });
    }
  }, [fileStatusQuery.data, queryClient]);
  useEffect(() => {
    if (!orgId) {
      return;
    }
    return watchGitSummary((summary) => {
      queryClient.setQueryData(
        gitOrgSummaryQueryKey(orgId),
        (prev: GitSourceSummary[] | undefined): GitSourceSummary[] => {
          const list = prev ?? [];
          const index = list.findIndex((item) => item.sourceId === summary.sourceId);
          if (index < 0) {
            return [...list, summary];
          }
          const next = list.slice();
          next[index] = summary;
          return next;
        },
      );
      queryClient.setQueryData(
        gitStatusQueryKey(summary.sourceId),
        (prev: GitStatusResponse | undefined): GitStatusResponse | undefined => {
          if (!prev?.isGit) {
            return prev;
          }
          if (!summary.isGit) {
            return prev;
          }
          return {
            ...prev,
            branch: summary.branch ?? null,
            detached: !summary.branch && Boolean(summary.head),
            head: summary.head ?? null,
            ahead: summary.ahead ?? 0,
            behind: summary.behind ?? 0,
            ...(summary.remote === false ? { remote: null } : {}),
          };
        },
      );
    }, orgId);
  }, [orgId, queryClient]);
  useEffect(() => {
    if (!orgId) {
      return;
    }
    return watchGitFileStatus((frame) => {
      if (frame.orgId !== orgId) {
        return;
      }
      queryClient.setQueryData(gitFileStatusQueryKey(frame.sourceId), {
        map: frame.map,
        stagedPaths: frame.stagedPaths,
        unstagedPaths: frame.unstagedPaths,
      });
    }, orgId);
  }, [orgId, queryClient]);
}

export function useDeskStoreSync(
  scopeId: string | null,
  options: { orgEntities?: boolean; orgId?: string } = {},
): boolean {
  const queryClient = useQueryClient();
  const threadOptions = useThreadLoadOptions();
  const { ready, agents, threads, boards, labels, issues, departments } = useDeskSlices(
    scopeId ?? '',
    threadOptions,
  );
  const automationsQuery = useQuery({
    ...deskAutomationsQuery(scopeId ?? ''),
    enabled: Boolean(scopeId),
  });
  const watchOrgId = options.orgId ?? scopeId;
  useEffect(() => {
    if (!scopeId || !watchOrgId) {
      return;
    }
    return watchAutomationsEvents(watchOrgId, (frame) => {
      queryClient.setQueryData(deskAutomationsQueryKey(scopeId), frame.items);
      if (useArchiveView.getState().view === 'archived') {
        queryClient.setQueryData(archivedAutomationsQueryKey(watchOrgId), frame.archivedItems);
      } else {
        void queryClient.invalidateQueries({ queryKey: archivedAutomationsQueryKey(watchOrgId) });
      }
    });
  }, [scopeId, watchOrgId, queryClient]);
  const { orgEntities = false } = options;
  useEffect(() => {
    if (!scopeId || !automationsQuery.data) {
      return;
    }
    useAutomationStore
      .getState()
      .replaceProject(scopeId, automationsQuery.data.map(toClientAutomation));
  }, [scopeId, automationsQuery.data]);
  useEffect(() => {
    if (!scopeId || !agents) {
      return;
    }
    useAgentStore
      .getState()
      .replaceOrg(
        scopeId,
        agents.items.filter((item) => item.status !== 'archived').map(toClientAgentFromPublic),
      );
  }, [scopeId, agents]);
  const threadsDisabled = threadOptions.categories?.length === 0;
  useEffect(() => {
    if (!scopeId || (!threads && !threadsDisabled)) {
      return;
    }
    const openedWorkflowThreads = useThreadStore
      .getState()
      .items.filter((item) => item.orgId === scopeId && item.kind === 'workflow');
    useThreadStore
      .getState()
      .replaceOrg(scopeId, [
        ...(threads ?? []).filter((thread) => thread.kind !== 'workflow').map(toClientThread),
        ...openedWorkflowThreads,
      ]);
    for (const thread of threads ?? []) {
      syncRunStateFromThread(thread.id, thread.activeRun ?? null);
    }
  }, [scopeId, threads, threadsDisabled]);
  useEffect(() => {
    if (!scopeId || !departments) {
      return;
    }
    useDepartmentStore.getState().replaceOrg(scopeId, departments.items.map(toClientDepartment));
  }, [scopeId, departments]);
  useEffect(() => {
    if (!orgEntities || !boards) {
      return;
    }
    useIssueBoardStore.getState().replaceAll(boards);
  }, [boards, orgEntities]);
  useEffect(() => {
    if (!orgEntities || !labels) {
      return;
    }
    useIssueLabelStore.getState().replaceAll(labels);
  }, [labels, orgEntities]);
  useEffect(() => {
    if (!orgEntities || !issues) {
      return;
    }
    useIssueStore.getState().replaceAll(issues);
  }, [issues, orgEntities]);
  return ready;
}
