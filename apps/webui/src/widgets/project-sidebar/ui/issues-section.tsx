import type { BoardStatus, IssueBoardRecord } from '@harnesys/studio-shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArchiveIcon, ArchiveRestoreIcon, PlusIcon, SquareKanbanIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useIssueBoardStore, useIssueStore } from '@/entities/issue';
import { useSessionStore } from '@/entities/session';
import { useThreadStore } from '@/entities/thread';
import { DESK_QUERY_KEY, deskBoardsQuery } from '@/features/desk';
import {
  createBoardFromTemplate,
  openBoardPresetDialog,
  resolveBoardIcon,
  restoreIssueBoard,
  setIssueBoardArchive,
} from '@/features/manage-issues';
import {
  countIssuesByCategory,
  STATUS_CATEGORY_LABELS,
} from '@/features/manage-issues/model/board-columns';
import { useOrgId } from '@/shared/config/location';
import { useStudioNavigation } from '@/shared/config/navigation';
import { entityColorTintClass, entityColorTintStyle } from '@/shared/lib/entity-colors';
import { setEntityRefDrag } from '@/shared/lib/entity-ref-drag';
import { isSearchableQuery } from '@/shared/lib/searchable-query';
import { cn } from '@/shared/lib/utils';
import { DropdownMenuItem } from '@/shared/ui/dropdown-menu';
import { Skeleton } from '@/shared/ui/skeleton';
import { matchesArchiveView, useArchiveView } from '../model/archive-view.store';
import { useIssueBoardsFold } from '../model/issue-boards-fold.store';
import { RowActivityTrailing } from '../model/row-status';
import { matchesSectionSearch, useSectionSearchStore } from '../model/section-search.store';
import { IssueThreadsSection } from './issue-threads-section';
import { SectionMenu } from './section-menu';
import { SectionSearch, SectionSearchEmpty, SectionSearchToggle } from './section-search';
import { SidebarCardAction } from './sidebar-card-action';
import { SidebarCardRow } from './sidebar-card-row';
import { SidebarEmpty } from './sidebar-empty';
import { SidebarGroupHeader } from './sidebar-group-header';

function isBoardArchived(board: IssueBoardRecord): boolean {
  return (
    board.status === 'archived' ||
    ((board as IssueBoardRecord & { archivedAt?: string | null }).archivedAt ?? null) !== null
  );
}

export function IssuesSection({
  activeBoardId,
  activeThreadId,
  onSelectDone,
  loading = false,
}: {
  activeBoardId: string | null;
  activeThreadId: string | null;
  onSelectDone: () => void;
  loading?: boolean;
}) {
  const orgId = useOrgId() ?? '';
  const queryClient = useQueryClient();
  const archiveView = useArchiveView((state) => state.view);
  const archivedView = archiveView === 'archived';
  const storedBoards = useIssueBoardStore((state) => state.boards);
  const archivedBoardsQuery = useQuery({
    ...deskBoardsQuery(orgId, true),
    enabled: Boolean(orgId) && archivedView,
  });
  const sourceBoards = archivedView ? (archivedBoardsQuery.data ?? []) : storedBoards;
  const issueCount = useIssueStore(
    (state) =>
      state.items.filter((item) => item.parentIssueId === null && item.archivedAt === null).length,
  );
  const { openBoard } = useStudioNavigation();
  const startCreation = useStartBoardCreation();
  const query = useSectionSearchStore((state) => state.queries.issues);
  const setQuery = useSectionSearchStore((state) => state.setQuery);
  const sorted = [...sourceBoards].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const activeBoards = sorted.filter((board) => matchesArchiveView('list', isBoardArchived(board)));
  const archivedBoards = sorted.filter((board) =>
    matchesArchiveView('archived', isBoardArchived(board)),
  );
  const listedBoards = archivedView ? archivedBoards : activeBoards;
  const visibleBoards = listedBoards.filter((board) => matchesSectionSearch(query, board.name));
  const boardById = new Map<string, IssueBoardRecord>();
  for (const board of storedBoards) {
    boardById.set(board.id, board);
  }
  if (archivedView) {
    for (const board of archivedBoardsQuery.data ?? []) {
      boardById.set(board.id, board);
    }
  }
  const threadBoards = [...boardById.values()];
  const boardsExpanded = useIssueBoardsFold((state) => state.expanded);
  const toggleBoardsExpanded = useIssueBoardsFold((state) => state.toggleExpanded);
  const boardsLoading = loading || (archivedView && archivedBoardsQuery.isPending);
  const toggleBoardArchive = async (board: IssueBoardRecord) => {
    if (!orgId) {
      return;
    }
    if (isBoardArchived(board)) {
      await restoreIssueBoard(orgId, board.id);
    } else {
      await setIssueBoardArchive(orgId, board.id);
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: [DESK_QUERY_KEY, 'boards'] }),
      queryClient.invalidateQueries({ queryKey: [DESK_QUERY_KEY, 'issues'] }),
      queryClient.invalidateQueries({ queryKey: [DESK_QUERY_KEY, 'threads'] }),
    ]);
  };
  const renderBoard = (board: IssueBoardRecord) => (
    <IssueBoardRow
      key={board.id}
      boardId={board.id}
      name={board.name}
      icon={board.icon}
      color={board.color}
      selected={activeBoardId === board.id}
      archived={isBoardArchived(board)}
      onSelect={() => {
        openBoard(board.id);
        onSelectDone();
      }}
      onToggleArchive={() => void toggleBoardArchive(board)}
    />
  );
  let boardsEmpty: ReactNode = null;
  if (listedBoards.length === 0) {
    if (boardsLoading) {
      boardsEmpty = <BoardsEmptyState loading onCreate={startCreation} />;
    } else if (archivedView) {
      boardsEmpty = (
        <SidebarEmpty
          title="No archived boards"
          hint="Archived boards are kept here."
          icon={SquareKanbanIcon}
          testId="issue-board-archived-empty"
        />
      );
    } else {
      boardsEmpty = <BoardsEmptyState loading={false} onCreate={startCreation} />;
    }
  }
  return (
    <div className="flex flex-col gap-2 pb-1">
      <SectionSearch
        section="issues"
        value={query}
        onValueChange={(value) => setQuery('issues', value)}
        label="Search issues"
        testId="issues-search"
      />
      <div className="flex min-w-0 flex-col gap-0.5" data-testid="issues-boards-section">
        <SidebarGroupHeader
          expanded={boardsExpanded}
          onToggle={toggleBoardsExpanded}
          icon={<SquareKanbanIcon />}
          label="Boards"
          count={listedBoards.length > 0 ? listedBoards.length : undefined}
          toggleTestId="issues-boards-toggle"
        />
        {boardsExpanded ? (
          <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-0.5">
              {visibleBoards.map(renderBoard)}
              {boardsEmpty}
              {isSearchableQuery(query) && listedBoards.length > 0 && visibleBoards.length === 0 ? (
                <SectionSearchEmpty
                  onClear={() => setQuery('issues', '')}
                  testId="issues-boards-search-empty"
                />
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
      <IssueThreadsSection
        boards={threadBoards}
        activeBoardId={activeBoardId}
        activeThreadId={activeThreadId}
        onSelectDone={onSelectDone}
      />
      <span className="sr-only" data-issue-count={issueCount} />
    </div>
  );
}

const NO_STATUSES: BoardStatus[] = [];

function useBoardCategoryStats(boardId: string) {
  const statuses = useIssueBoardStore(
    (state) => state.boards.find((board) => board.id === boardId)?.statuses ?? NO_STATUSES,
  );
  const issues = useIssueStore(
    useShallow((state) =>
      state.items.filter((item) => item.boardId === boardId && item.archivedAt === null),
    ),
  );
  return countIssuesByCategory(statuses, issues);
}

function useBoardHasActiveIssue(boardId: string): boolean {
  const issueIds = useIssueStore(
    useShallow((state) =>
      state.items.filter((item) => item.boardId === boardId).map((item) => item.id),
    ),
  );
  const threads = useThreadStore(useShallow((state) => state.items));
  return useSessionStore(
    useShallow((state) =>
      threads.some(
        (thread) =>
          thread.issueId !== undefined &&
          thread.issueId !== null &&
          issueIds.includes(thread.issueId) &&
          Boolean(state.activeRuns[thread.id]),
      ),
    ),
  );
}

function IssueBoardRow({
  boardId,
  name,
  icon,
  color,
  selected,
  archived = false,
  onSelect,
  onToggleArchive,
}: {
  boardId: string;
  name: string;
  icon: string;
  color: string | null;
  selected: boolean;
  archived?: boolean;
  onSelect: () => void;
  onToggleArchive: () => void;
}) {
  const stats = useBoardCategoryStats(boardId);
  const active = useBoardHasActiveIssue(boardId);
  const BoardIcon = resolveBoardIcon(icon);
  const statsText =
    stats.length === 0
      ? 'no issues'
      : stats
          .map((item) => `${item.count} ${STATUS_CATEGORY_LABELS[item.category].toLowerCase()}`)
          .join(' · ');
  return (
    <SidebarCardRow
      testId={`issue-board-${boardId}`}
      selected={selected}
      archived={archived}
      dataAttributes={{ 'data-active-issue': active ? 'true' : 'false' }}
      leading={
        <span
          className={cn(
            'inline-flex size-7 shrink-0 items-center justify-center rounded-lg',
            entityColorTintClass(color),
          )}
          style={entityColorTintStyle(color)}
        >
          <BoardIcon className="size-4" />
        </span>
      }
      title={name}
      meta={statsText}
      metaRight={
        active ? (
          <RowActivityTrailing activity="running" testId={`issue-board-active-${boardId}`} />
        ) : null
      }
      actionsCount={1}
      actions={
        <SidebarCardAction
          label={archived ? 'Restore board' : 'Archive board'}
          icon={archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
          data-testid={
            archived ? `issue-board-restore-${boardId}` : `issue-board-archive-${boardId}`
          }
          onClick={(event) => {
            event.stopPropagation();
            onToggleArchive();
          }}
        />
      }
      draggable
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'copy';
        setEntityRefDrag(event.dataTransfer, { kind: 'board', id: boardId, name });
      }}
      onClick={onSelect}
    />
  );
}

function BoardsEmptyState({ loading, onCreate }: { loading: boolean; onCreate: () => void }) {
  if (loading) {
    return (
      <div className="flex flex-col gap-1 px-1">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
      </div>
    );
  }
  return (
    <SidebarEmpty
      title="No boards yet"
      hint="Group issues into a board and track them."
      icon={SquareKanbanIcon}
      actionLabel="New board"
      onAction={onCreate}
      testId="issue-board-empty"
    />
  );
}

export function IssuesSectionActions() {
  const startCreation = useStartBoardCreation();
  return (
    <SectionMenu label="Issues actions" contentClassName="w-48" testId="issues-section-menu">
      <SectionSearchToggle section="issues" />
      <DropdownMenuItem data-testid="issue-board-create" onClick={startCreation}>
        <PlusIcon className="size-3" />
        New board
      </DropdownMenuItem>
    </SectionMenu>
  );
}

function useStartBoardCreation(): () => void {
  const orgId = useOrgId() ?? '';
  const { openBoard } = useStudioNavigation();
  return () => {
    if (!orgId) {
      return;
    }
    void openBoardPresetDialog(orgId).then((template) => {
      if (!template) {
        return;
      }
      return createBoardFromTemplate(orgId, template).then((boardId) => {
        if (boardId) {
          openBoard(boardId);
        }
      });
    });
  };
}
