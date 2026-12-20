import type { BoardStatus } from '@harnesys/studio-shared';
import { PlusIcon, SquareKanbanIcon } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useIssueBoardStore, useIssueStore } from '@/entities/issue';
import { useSessionStore } from '@/entities/session';
import { useThreadStore } from '@/entities/thread';
import {
  createBoardFromTemplate,
  openBoardPresetDialog,
  resolveBoardIcon,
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
import { StatusDot } from '@/shared/ui/status-dot';
import { useIssueBoardsFold } from '../model/issue-boards-fold.store';
import { matchesSectionSearch, useSectionSearchStore } from '../model/section-search.store';
import { ArchivedSidebarSection } from './archived-sidebar-section';
import { IssueThreadsSection } from './issue-threads-section';
import { SectionMenu } from './section-menu';
import { SectionSearch, SectionSearchEmpty, SectionSearchToggle } from './section-search';
import { SidebarCardRow } from './sidebar-card-row';
import { SidebarEmpty } from './sidebar-empty';
import { SidebarGroupHeader } from './sidebar-group-header';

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
  const boards = useIssueBoardStore((state) => state.boards);
  const issueCount = useIssueStore(
    (state) =>
      state.items.filter((item) => item.parentIssueId === null && item.archivedAt === null).length,
  );
  const { openBoard } = useStudioNavigation();
  const startCreation = useStartBoardCreation();
  const query = useSectionSearchStore((state) => state.queries.issues);
  const setQuery = useSectionSearchStore((state) => state.setQuery);
  const sorted = [...boards].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const activeBoards = sorted.filter((board) => board.status !== 'archived');
  const archivedBoards = sorted.filter((board) => board.status === 'archived');
  const visibleBoards = activeBoards.filter((board) => matchesSectionSearch(query, board.name));
  const visibleArchivedBoards = archivedBoards.filter((board) =>
    matchesSectionSearch(query, board.name),
  );
  const boardsExpanded = useIssueBoardsFold((state) => state.expanded);
  const toggleBoardsExpanded = useIssueBoardsFold((state) => state.toggleExpanded);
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
          count={activeBoards.length > 0 ? activeBoards.length : undefined}
          toggleTestId="issues-boards-toggle"
        />
        {boardsExpanded ? (
          <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-0.5">
              {visibleBoards.map((board) => (
                <IssueBoardRow
                  key={board.id}
                  boardId={board.id}
                  name={board.name}
                  icon={board.icon}
                  color={board.color}
                  selected={activeBoardId === board.id}
                  onSelect={() => {
                    openBoard(board.id);
                    onSelectDone();
                  }}
                />
              ))}
              {sorted.length === 0 ? (
                <BoardsEmptyState loading={loading} onCreate={startCreation} />
              ) : null}
              {isSearchableQuery(query) &&
              activeBoards.length > 0 &&
              visibleBoards.length === 0 &&
              visibleArchivedBoards.length === 0 ? (
                <SectionSearchEmpty
                  onClear={() => setQuery('issues', '')}
                  testId="issues-boards-search-empty"
                />
              ) : null}
            </div>
            <ArchivedSidebarSection
              count={visibleArchivedBoards.length}
              testId="issues-archived-section"
            >
              {visibleArchivedBoards.map((board) => (
                <IssueBoardRow
                  key={board.id}
                  boardId={board.id}
                  name={board.name}
                  icon={board.icon}
                  color={board.color}
                  selected={activeBoardId === board.id}
                  onSelect={() => {
                    openBoard(board.id);
                    onSelectDone();
                  }}
                />
              ))}
            </ArchivedSidebarSection>
          </div>
        ) : null}
      </div>
      <IssueThreadsSection
        boards={sorted}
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
  onSelect,
}: {
  boardId: string;
  name: string;
  icon: string;
  color: string | null;
  selected: boolean;
  onSelect: () => void;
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
      dataAttributes={{ 'data-active-issue': active ? 'true' : 'false' }}
      leading={
        <span
          className={cn(
            'relative inline-flex size-7 shrink-0 items-center justify-center rounded-lg',
            entityColorTintClass(color),
          )}
          style={entityColorTintStyle(color)}
        >
          <BoardIcon className="size-4" />
          {active ? (
            <span
              className="absolute -top-0.5 -left-0.5 flex"
              data-testid={`issue-board-active-${boardId}`}
            >
              <StatusDot
                tone="live"
                label="Issue threads running"
                className="size-2 ring-2 ring-sidebar"
              />
            </span>
          ) : null}
        </span>
      }
      title={name}
      meta={statsText}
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
