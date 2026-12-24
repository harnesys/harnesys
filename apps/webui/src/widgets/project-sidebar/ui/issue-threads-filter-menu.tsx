import type { IssueBoardRecord } from '@harnesys/studio-shared';
import { useIssueBoardStore } from '@/entities/issue';
import {
  boardScopeOf,
  ISSUE_THREADS_SCOPE_ALL,
  ISSUE_THREADS_SCOPE_CURRENT,
  useIssueThreadsFilter,
} from '../model/issue-threads-filter.store';
import { SidebarMenu, type SidebarMenuSection } from './sidebar-menu';

const STATUS_COLOR_FALLBACK = '#94a3b8';

interface IssueThreadsFilterMenuProps {
  allowCurrentBoard: boolean;
  testId: string;
  boards?: readonly IssueBoardRecord[];
  loading?: boolean;
}

export function IssueThreadsFilterMenu({
  allowCurrentBoard,
  testId,
  boards: boardsProp,
  loading = false,
}: IssueThreadsFilterMenuProps) {
  const storedBoards = useIssueBoardStore((state) => state.boards);
  const boards = boardsProp ?? storedBoards;
  const boardScope = useIssueThreadsFilter((state) => state.boardScope);
  const hiddenStatuses = useIssueThreadsFilter((state) => state.hiddenStatuses);
  const onlyActive = useIssueThreadsFilter((state) => state.onlyActive);
  const showFinished = useIssueThreadsFilter((state) => state.showFinished);
  const setBoardScope = useIssueThreadsFilter((state) => state.setBoardScope);
  const toggleStatus = useIssueThreadsFilter((state) => state.toggleStatus);
  const toggleOnlyActive = useIssueThreadsFilter((state) => state.toggleOnlyActive);
  const toggleShowFinished = useIssueThreadsFilter((state) => state.toggleShowFinished);
  const reset = useIssueThreadsFilter((state) => state.reset);
  const statusOptions = collectStatusOptions(boards);
  const filtersActive =
    boardScope !== ISSUE_THREADS_SCOPE_CURRENT ||
    hiddenStatuses.length > 0 ||
    onlyActive ||
    showFinished;
  const sections: SidebarMenuSection[] = [
    {
      id: 'board',
      label: 'Board',
      items: [
        {
          kind: 'radio',
          id: 'board-scope',
          value: boardScope,
          onValueChange: setBoardScope,
          options: [
            ...(allowCurrentBoard
              ? [
                  {
                    value: ISSUE_THREADS_SCOPE_CURRENT,
                    label: 'Current board',
                    testId: 'issue-threads-scope-current',
                  },
                ]
              : []),
            {
              value: ISSUE_THREADS_SCOPE_ALL,
              label: 'All boards',
              testId: 'issue-threads-scope-all',
            },
            ...boards.map((board) => ({
              value: boardScopeOf(board.id),
              label: board.name,
              testId: `issue-threads-scope-${board.id}`,
            })),
          ],
        },
      ],
    },
  ];
  if (statusOptions.length > 0) {
    sections.push({
      id: 'status',
      label: 'Status',
      items: statusOptions.map((option) => ({
        kind: 'checkbox' as const,
        id: option.key,
        label: <span className="truncate">{option.label}</span>,
        testId: `issue-threads-status-${option.key}`,
        checked: !hiddenStatuses.includes(option.key),
        onCheckedChange: () => toggleStatus(option.key),
        leading: (
          <span
            className="size-2 shrink-0 rounded-full"
            style={{ backgroundColor: option.color ?? STATUS_COLOR_FALLBACK }}
          />
        ),
      })),
    });
  }
  sections.push({
    id: 'show',
    label: 'Show',
    items: [
      {
        kind: 'switch',
        id: 'only-active',
        label: 'Only active',
        testId: 'issue-threads-only-active',
        checked: onlyActive,
        onCheckedChange: toggleOnlyActive,
      },
      {
        kind: 'switch',
        id: 'show-finished',
        label: 'Finished threads',
        testId: 'issue-threads-show-finished',
        checked: showFinished,
        onCheckedChange: toggleShowFinished,
      },
    ],
  });
  if (filtersActive) {
    sections.push({
      id: 'reset',
      items: [
        {
          kind: 'action',
          id: 'reset-filters',
          label: 'Reset filters',
          testId: 'issue-threads-filter-reset',
          onClick: reset,
        },
      ],
    });
  }
  return (
    <SidebarMenu
      config={{
        trigger: {
          label: 'Filter issue threads',
          testId,
          icon: 'filter',
          active: filtersActive,
          loading,
        },
        sections,
      }}
    />
  );
}

function collectStatusOptions(
  boards: readonly IssueBoardRecord[],
): { key: string; label: string; color: string | null }[] {
  const options: { key: string; label: string; color: string | null }[] = [];
  const seen = new Set<string>();
  for (const board of boards) {
    for (const status of [...board.statuses].sort((a, b) => a.order - b.order)) {
      if (seen.has(status.key)) {
        continue;
      }
      seen.add(status.key);
      options.push({ key: status.key, label: status.label, color: status.color ?? null });
    }
  }
  return options;
}
