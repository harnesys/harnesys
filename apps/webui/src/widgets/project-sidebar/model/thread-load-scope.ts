import type { ThreadCategory } from '@harnesys/contracts';
import type { IssueBoardRecord } from '@harnesys/studio-shared';
import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useIssueBoardStore } from '@/entities/issue';
import type { ListThreadsQueryOptions } from '@/shared/api';
import { useStudioLocation } from '@/shared/config/location';
import { useAccordionStore } from './accordion.store';
import { useAllSection } from './all-section.store';
import { ALL_THREAD_KINDS, type AllThreadKind } from './all-threads-view';
import { useArchiveView } from './archive-view.store';
import { useEvalsFilter } from './evals-filter.store';
import { type IssueThreadFilterState, resolveBoardId } from './issue-thread-filter';
import { useIssueThreadsFilter } from './issue-threads-filter.store';

export interface IssueThreadQueryState extends Omit<IssueThreadFilterState, 'archivedView'> {
  showFinished: boolean;
}

export interface BuildThreadLoadScopeInput {
  hiddenSections: Partial<Record<string, boolean>>;
  hiddenKinds: readonly AllThreadKind[];
  issueThreadsExpanded: boolean;
  evalThreadsExpanded: boolean;
  activeBoardId: string | null;
  boardRoute: boolean;
  issueState: IssueThreadQueryState;
  boards: readonly IssueBoardRecord[];
  archivedView: boolean;
}

export function buildIssueThreadQueryOptions(input: {
  state: IssueThreadQueryState;
  boards: readonly IssueBoardRecord[];
  activeBoardId: string | null;
  archivedView: boolean;
}): Pick<
  ListThreadsQueryOptions,
  'issueBoardId' | 'issueStatusKeys' | 'onlyActive' | 'excludeFinished'
> {
  const options: Pick<
    ListThreadsQueryOptions,
    'issueBoardId' | 'issueStatusKeys' | 'onlyActive' | 'excludeFinished'
  > = {};
  const boardId = resolveBoardId(input.state.boardScope, input.activeBoardId, input.boards);
  if (boardId !== null) {
    options.issueBoardId = boardId;
  }
  if (input.state.hiddenStatuses.length > 0) {
    const keys = new Set<string>();
    for (const board of input.boards) {
      for (const status of board.statuses) {
        if (!input.state.hiddenStatuses.includes(status.key)) {
          keys.add(status.key);
        }
      }
    }
    options.issueStatusKeys = [...keys].sort();
  }
  if (input.state.onlyActive) {
    options.onlyActive = true;
  }
  if (!input.archivedView && !input.state.showFinished) {
    options.excludeFinished = true;
  }
  return options;
}

export function buildVisibleThreadCategories(input: BuildThreadLoadScopeInput): ThreadCategory[] {
  const categories = new Set<ThreadCategory>();
  if (!input.hiddenSections.threads) {
    for (const kind of ALL_THREAD_KINDS) {
      if (kind !== 'workflows' && !input.hiddenKinds.includes(kind)) {
        categories.add(kind);
      }
    }
  }
  if (!input.hiddenSections.issues && input.issueThreadsExpanded) {
    categories.add('issues');
  }
  if (!input.hiddenSections.evals && input.evalThreadsExpanded) {
    categories.add('evals');
  }
  if (input.boardRoute) {
    categories.add('issues');
  }
  return [...categories].sort();
}

export function buildThreadLoadOptions(input: BuildThreadLoadScopeInput): ListThreadsQueryOptions {
  const categories = buildVisibleThreadCategories(input);
  const options: ListThreadsQueryOptions = { categories };
  if (!categories.includes('issues')) {
    return options;
  }
  if (input.boardRoute && input.activeBoardId !== null) {
    return { ...options, issueBoardId: input.activeBoardId };
  }
  if (input.boardRoute) {
    return options;
  }
  return {
    ...options,
    ...buildIssueThreadQueryOptions({
      state: input.issueState,
      boards: input.boards,
      activeBoardId: input.activeBoardId,
      archivedView: input.archivedView,
    }),
  };
}

export function useIssueThreadQueryOptions(
  activeBoardId: string | null,
  archivedView: boolean,
  applyFilters = true,
): Pick<
  ListThreadsQueryOptions,
  'issueBoardId' | 'issueStatusKeys' | 'onlyActive' | 'excludeFinished'
> {
  const issueState = useIssueThreadsFilter(
    useShallow((state) => ({
      boardScope: state.boardScope,
      hiddenStatuses: state.hiddenStatuses,
      onlyActive: state.onlyActive,
      showFinished: state.showFinished,
    })),
  );
  const boards = useIssueBoardStore((state) => state.boards);
  return useMemo(() => {
    if (!applyFilters) {
      return activeBoardId !== null ? { issueBoardId: activeBoardId } : {};
    }
    return buildIssueThreadQueryOptions({
      state: issueState,
      boards,
      activeBoardId,
      archivedView,
    });
  }, [activeBoardId, applyFilters, archivedView, boards, issueState]);
}

export function useVisibleThreadCategories(): ThreadCategory[] {
  const hiddenSections = useAccordionStore((state) => state.hidden);
  const hiddenKinds = useAllSection((state) => state.hiddenKinds);
  const issueThreadsExpanded = useIssueThreadsFilter((state) => state.expanded);
  const evalThreadsExpanded = useEvalsFilter((state) => state.threadsExpanded);
  const { focus } = useStudioLocation();
  const boardRoute = focus.kind === 'board';
  const hiddenThreads = Boolean(hiddenSections.threads);
  const hiddenIssues = Boolean(hiddenSections.issues);
  const hiddenEvals = Boolean(hiddenSections.evals);
  return useMemo(
    () =>
      buildVisibleThreadCategories({
        hiddenSections: {
          threads: hiddenThreads,
          issues: hiddenIssues,
          evals: hiddenEvals,
        },
        hiddenKinds,
        issueThreadsExpanded,
        evalThreadsExpanded,
        activeBoardId: boardRoute ? focus.boardId : null,
        boardRoute,
        issueState: {
          boardScope: 'all',
          hiddenStatuses: [],
          onlyActive: false,
          showFinished: false,
        },
        boards: [],
        archivedView: false,
      }),
    [
      boardRoute,
      evalThreadsExpanded,
      focus,
      hiddenEvals,
      hiddenIssues,
      hiddenKinds,
      hiddenThreads,
      issueThreadsExpanded,
    ],
  );
}

export function useThreadLoadOptions(): ListThreadsQueryOptions {
  const hiddenSections = useAccordionStore((state) => state.hidden);
  const hiddenKinds = useAllSection((state) => state.hiddenKinds);
  const issueThreadsExpanded = useIssueThreadsFilter((state) => state.expanded);
  const evalThreadsExpanded = useEvalsFilter((state) => state.threadsExpanded);
  const issueState = useIssueThreadsFilter(
    useShallow((state) => ({
      boardScope: state.boardScope,
      hiddenStatuses: state.hiddenStatuses,
      onlyActive: state.onlyActive,
      showFinished: state.showFinished,
    })),
  );
  const boards = useIssueBoardStore((state) => state.boards);
  const archivedView = useArchiveView((state) => state.view) === 'archived';
  const { focus } = useStudioLocation();
  const boardRoute = focus.kind === 'board';
  const activeBoardId = boardRoute ? focus.boardId : null;
  const hiddenThreads = Boolean(hiddenSections.threads);
  const hiddenIssues = Boolean(hiddenSections.issues);
  const hiddenEvals = Boolean(hiddenSections.evals);
  return useMemo(
    () =>
      buildThreadLoadOptions({
        hiddenSections: {
          threads: hiddenThreads,
          issues: hiddenIssues,
          evals: hiddenEvals,
        },
        hiddenKinds,
        issueThreadsExpanded,
        evalThreadsExpanded,
        activeBoardId,
        boardRoute,
        issueState,
        boards,
        archivedView,
      }),
    [
      activeBoardId,
      archivedView,
      boardRoute,
      boards,
      evalThreadsExpanded,
      hiddenEvals,
      hiddenIssues,
      hiddenKinds,
      hiddenThreads,
      issueState,
      issueThreadsExpanded,
    ],
  );
}
